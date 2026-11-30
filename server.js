// Random video chat: matchmaking + WebRTC signaling. Video/audio go peer-to-peer.
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const page = fs.readFileSync(path.join(__dirname, 'index.html'));

const server = http.createServer((req, res) => {
  if (req.url === '/api/turn') {
    const key = (process.env.METERED_API_KEY || '').trim();
    https.get(`https://metered.live{encodeURIComponent(key)}`, r => {
      let data = '';
      r.on('data', chunk => data += chunk);
      r.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(data);
      });
    }).on('error', err => {
          if (req.url.startsWith('/logo')) {
    res.writeHead(200, { 'Content-Type': 'image/jpeg' });
    return res.end(fs.readFileSync(path.join(__dirname, 'logo.png.JPG')));
  }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ urls: 'stun:://google.com' }]));
    });
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
});

const wss = new WebSocketServer({ server, maxPayload: 20000 });

let waiting = null;
const reports = new Map(); // ip -> report count
const bans = new Map();    // ip -> ban expiry (ms)
const BAN_AFTER = 3, BAN_MS = 24 * 3600 * 1000;

const ipOf = req => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').trim();
const send = (ws, o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

function unpair(ws, notify = true) {
  if (waiting === ws) waiting = null;
  const p = ws.peer; ws.peer = null;
  if (p) { p.peer = null; if (notify) send(p, { t: 'left' }); }
}
function match(ws) {
  unpair(ws);
  if (waiting && waiting !== ws && waiting.readyState === 1) {
    const o = waiting; waiting = null;
    ws.peer = o; o.peer = ws;
    send(o, { t: 'matched', initiator: true });
    send(ws, { t: 'matched', initiator: false });
  } else waiting = ws;
}

wss.on('connection', (ws, req) => {
  ws.ip = ipOf(req);
  if ((bans.get(ws.ip) || 0) > Date.now()) { send(ws, { t: 'banned' }); return ws.close(); }
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'find') return match(ws);
    if (m.t === 'stop') return unpair(ws);
    if (m.t === 'report' && ws.peer) {
      const bad = ws.peer, n = (reports.get(bad.ip) || 0) + 1;
      reports.set(bad.ip, n);
      console.log('REPORT', new Date().toISOString(), bad.ip, 'count', n); // review these
      if (n >= BAN_AFTER) { bans.set(bad.ip, Date.now() + BAN_MS); send(bad, { t: 'banned' }); bad.close(); }
      return unpair(ws);
    }
    if (ws.peer && ['offer', 'answer', 'ice', 'chat'].includes(m.t)) {
      send(ws.peer, { t: m.t, d: m.d, text: typeof m.text === 'string' ? m.text.slice(0, 500) : undefined });
    }
  });
  ws.on('close', () => unpair(ws));
});

server.listen(PORT, () => console.log('Running on http://localhost:' + PORT));
