// Server nhẹ cho Render free (0.1 CPU): chỉ quản lý phòng và chuyển tiếp trạng thái xe.
// Vật lý chạy trên máy từng người chơi, server không tính toán gì nặng.
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const PUB = fs.existsSync(path.join(__dirname, 'public')) ? path.join(__dirname, 'public') : __dirname;
const MIME = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.js': 'text/javascript' };
const MAX_PLAYERS = 8, NCARS = 12;

const server = http.createServer((req, res) => {
  let f = req.url.split('?')[0];
  if (f === '/') f = '/index.html';
  const p = path.join(PUB, path.normalize(f));
  if (!p.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 2048 });
const rooms = new Map();
let nextId = 1;

const clean = (s) => String(s || 'Người chơi').replace(/[<>&"]/g, '').trim().slice(0, 14) || 'Người chơi';
const carOf = (v) => (Number.isInteger(v) && v >= 0 && v < NCARS ? v : 0);
const out = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const bcast = (room, o, except) => { for (const p of room.players.values()) if (p.ws !== except) out(p.ws, o); };

function roomInfo(room) {
  return {
    t: 'room', code: room.code, host: room.host, laps: room.laps, state: room.state,
    players: [...room.players].map(([id, p]) => ({ id, name: p.name, car: p.car })),
  };
}

function newCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)];
    if (!rooms.has(c)) return c;
  }
}

function endRace(room) {
  if (room.state !== 'racing') return;
  clearTimeout(room.timer);
  room.state = 'lobby';
  const res = room.fin.slice();
  for (const [id, p] of room.players) if (!res.find((r) => r.id === id)) res.push({ id, name: p.name, time: null });
  bcast(room, { t: 'end', res });
  bcast(room, roomInfo(room));
}

function leaveRoom(ws) {
  const room = ws.room;
  if (!room) return;
  room.players.delete(ws.id);
  ws.room = null;
  if (room.players.size === 0) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  if (room.host === ws.id) room.host = room.players.keys().next().value;
  bcast(room, roomInfo(room));
  if (room.state === 'racing' && room.players.size === room.fin.filter((f) => room.players.has(f.id)).length) endRace(room);
}

function joinRoom(ws, room, name, car) {
  ws.room = room;
  room.players.set(ws.id, { ws, name: clean(name), car: carOf(car) });
  bcast(room, roomInfo(room));
}

wss.on('connection', (ws) => {
  ws.id = nextId++;
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  out(ws, { t: 'hi', id: ws.id });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const room = ws.room;

    if (m.t === 'create' && !room) {
      const r = { code: newCode(), host: ws.id, laps: 3, state: 'lobby', players: new Map(), fin: [], timer: null };
      rooms.set(r.code, r);
      joinRoom(ws, r, m.name, m.car);
    } else if (m.t === 'join' && !room) {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return out(ws, { t: 'err', m: 'Không tìm thấy phòng.' });
      if (r.state !== 'lobby') return out(ws, { t: 'err', m: 'Phòng đang đua, đợi ván sau nhé.' });
      if (r.players.size >= MAX_PLAYERS) return out(ws, { t: 'err', m: 'Phòng đã đầy (tối đa 8).' });
      joinRoom(ws, r, m.name, m.car);
    } else if (!room) {
      return;
    } else if (m.t === 'info' && room.state === 'lobby') {
      const p = room.players.get(ws.id);
      p.name = clean(m.name); p.car = carOf(m.car);
      bcast(room, roomInfo(room));
    } else if (m.t === 'laps' && room.host === ws.id && room.state === 'lobby') {
      room.laps = Math.max(1, Math.min(10, m.v | 0));
      bcast(room, roomInfo(room));
    } else if (m.t === 'start' && room.host === ws.id && room.state === 'lobby') {
      room.state = 'racing';
      room.fin = [];
      bcast(room, roomInfo(room));
      bcast(room, { t: 'go', order: [...room.players.keys()], laps: room.laps });
    } else if (m.t === 's' && room.state === 'racing') {
      bcast(room, { t: 's', id: ws.id, x: m.x, y: m.y, a: m.a, vx: m.vx, vy: m.vy, n: m.n }, ws);
    } else if (m.t === 'fin' && room.state === 'racing') {
      if (room.fin.find((f) => f.id === ws.id)) return;
      const time = Math.max(0, Math.min(3600, Number(m.time) || 0));
      room.fin.push({ id: ws.id, name: room.players.get(ws.id).name, time });
      bcast(room, { t: 'fin', id: ws.id, pos: room.fin.length, time });
      if (room.fin.length === 1) room.timer = setTimeout(() => endRace(room), 25000);
      if (room.fin.length >= room.players.size) endRace(room);
    } else if (m.t === 'leave') {
      leaveRoom(ws);
    }
  });

  ws.on('close', () => leaveRoom(ws));
});

// Dọn kết nối chết
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 30000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Drift Online chạy ở cổng ' + PORT));
