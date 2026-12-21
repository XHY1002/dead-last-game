const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const gzipCache = new Map();
const WebSocket = require('ws');
const root = __dirname;
const rooms = new Map();
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const filename = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!filename.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(filename, (error, content) => {
    if (error) { res.writeHead(404).end('Not found'); return; }
    const headers = { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': path.extname(filename) === '.html' ? 'no-cache' : 'public, max-age=300' };
    if (/\.(?:html|js|css)$/.test(filename) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
      const cached = gzipCache.get(filename);
      if (cached) { res.writeHead(200, headers); res.end(cached); return; }
      zlib.gzip(content, { level: 6 }, (gzipError, compressed) => {
        if (gzipError) { delete headers['Content-Encoding']; delete headers.Vary; res.writeHead(200, headers); res.end(content); return; }
        gzipCache.set(filename, compressed);
        res.writeHead(200, headers); res.end(compressed);
      });
      return;
    }
    res.writeHead(200, headers);
    res.end(content);
  });
});
const wss = new WebSocket.Server({ server });
const send = (ws, message) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)); };
const log = (room, text) => { room.log.push(text); room.log = room.log.slice(-12); };
const freshRoom = code => ({ code, players: [], bullets: [], turn: 0, phase: 'lobby', round: 0, saw: false, cuffs: null, log: ['Waiting for players.'] });
const publish = room => {
  const state = { type: 'state', phase: room.phase, round: room.round, turn: room.turn, bullets: room.bullets.length, live: room.bullets.filter(Boolean).length, saw: room.saw, cuffs: room.cuffs,
    players: room.players.map(p => ({ id: p.id, name: p.name, hp: p.hp, maxHp: p.maxHp, items: p.items, x: p.x, z: p.z })), winnerId: room.phase === 'ended' ? room.players.find(p => p.hp > 0)?.id || null : null, log: room.log.slice(-6) };
  for (const player of room.players) send(player.ws, state);
};
const startRound = room => {
  if (room.players.length < 2) return;
  room.round++;
  for (const player of room.players) {
    player.maxHp = Math.min(5, 2 + Math.floor((room.round - 1) / 2));
    player.hp = player.hp <= 0 ? player.maxHp : Math.min(player.maxHp, player.hp + (room.round > 1 ? 1 : 0));
    const pool = ['放大镜', '香烟', '手铐', '啤酒', '手锯', '逆转器', '肾上腺素', '一次性手机', '过期药品'];
    player.items = Array.from({ length: Math.min(3, 1 + Math.ceil(room.round / 2)) }, () => pool[Math.floor(Math.random() * pool.length)]);
  }
  const count = 3 + Math.min(room.round, 4), live = Math.max(1, Math.floor(count * (0.4 + Math.random() * 0.3)));
  room.bullets = [...Array(live).fill(true), ...Array(count - live).fill(false)].sort(() => Math.random() - 0.5);
  room.saw = false; room.cuffs = null; room.phase = 'playing'; log(room, `Round ${room.round} loaded.`); publish(room);
};
const finishAction = (room, keepTurn = false) => {
  const survivors = room.players.filter(p => p.hp > 0);
  if (room.players.length > 1 && survivors.length <= 1) { room.phase = 'ended'; log(room, `${survivors[0]?.name || 'No one'} wins.`); publish(room); return; }
  if (!room.bullets.length) { room.phase = 'lobby'; log(room, 'Magazine empty. Start the next round.'); publish(room); return; }
  if (!keepTurn) {
    for (let step = 1; step <= room.players.length; step++) {
      const candidateIndex = (room.turn + step) % room.players.length;
      const candidate = room.players[candidateIndex];
      if (candidate.hp <= 0) continue;
      if (room.cuffs === candidate.id) {
        log(room, `${candidate.name} is cuffed and skips.`);
        room.cuffs = null;
        continue;
      }
      room.turn = candidateIndex;
      break;
    }
  }
  publish(room);
};
const useItem = (room, player, item, targetId) => {
  const index = player.items.indexOf(item);
  if (index < 0) return false;
  const enemy = room.players.find(p => p.id === targetId && p.id !== player.id);
  switch (item) {
    case '放大镜': log(room, `${player.name} checks the chamber: ${room.bullets[0] ? 'live' : 'blank'}.`); break;
    case '香烟': if (player.hp >= player.maxHp) return false; player.hp = Math.min(player.maxHp, player.hp + 1); log(room, `${player.name} heals 1.`); break;
    case '手铐': if (!enemy) return false; room.cuffs = enemy.id; log(room, `${player.name} cuffs ${enemy.name}.`); break;
    case '啤酒': if (!room.bullets.length) return false; room.bullets.shift(); log(room, `${player.name} ejects the chamber.`); break;
    case '手锯': room.saw = true; log(room, `${player.name} saws off the barrel.`); break;
    case '逆转器': if (!room.bullets.length) return false; room.bullets[0] = !room.bullets[0]; log(room, `${player.name} reverses the chamber.`); break;
    case '肾上腺素': {
      if (!enemy || !enemy.items.length) return false;
      const stolen = enemy.items.shift(); player.items.splice(index, 1); log(room, `${player.name} steals and uses ${stolen}.`);
      return useItem(room, player, stolen, room.players.find(p => p.id !== player.id)?.id);
    }
    case '一次性手机': {
      if (room.bullets.length < 2) return false;
      const n = 1 + Math.floor(Math.random() * (room.bullets.length - 1)); log(room, `Phone: bullet ${n + 1} is ${room.bullets[n] ? 'live' : 'blank'}.`); break;
    }
    case '过期药品':
      if (Math.random() < 0.5) { player.hp = Math.min(player.maxHp, player.hp + 2); log(room, `${player.name} heals with expired medicine.`); }
      else { player.hp--; log(room, `${player.name} loses 1 health to expired medicine.`); }
      break;
    default: return false;
  }
  player.items.splice(player.items.indexOf(item), 1);
  return true;
};
wss.on('connection', ws => {
  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'join') {
      const code = String(msg.room || 'NIGHT').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'NIGHT';
      let room = rooms.get(code); if (!room) { room = freshRoom(code); rooms.set(code, room); }
      if (room.players.length >= 4 || room.phase === 'playing') { send(ws, { type: 'error', message: 'Room is full or game is in progress.' }); return; }
      const player = { id: Math.random().toString(36).slice(2, 9), name: String(msg.name || 'Player').slice(0, 12), hp: 2, maxHp: 2, items: [], x: 0, z: 0, ws };
      room.players.push(player); ws.room = room; ws.player = player;
      log(room, `${player.name} joined.`); send(ws, { type: 'welcome', id: player.id, room: code }); publish(room); return;
    }
    const room = ws.room, player = ws.player; if (!room || !player) return;
    if (msg.type === 'start' && room.players.length >= 2 && room.phase !== 'playing' && (room.players[0] === player || room.phase === 'ended')) startRound(room);
    if (msg.type === 'move') { player.x = Math.max(-3, Math.min(3, Number(msg.x) || 0)); player.z = Math.max(-3, Math.min(3, Number(msg.z) || 0)); for (const p of room.players) send(p.ws, { type: 'positions', players: room.players.map(q => ({ id: q.id, x: q.x, z: q.z })) }); }
    if (msg.type === 'item' && room.phase === 'playing' && room.players[room.turn] === player && useItem(room, player, msg.item, msg.target)) publish(room);
    if (msg.type === 'shoot' && room.phase === 'playing' && room.players[room.turn] === player && room.bullets.length) {
      const target = msg.target === 'self' ? player : room.players.find(p => p.id === msg.target); if (!target) return;
      const live = room.bullets.shift(), damage = live ? (room.saw ? 2 : 1) : 0; room.saw = false; target.hp -= damage;
      log(room, `${player.name} fires at ${target.name}: ${live ? `${damage} damage` : 'blank'}.`);
      finishAction(room, target === player && !live);
    }
  });
  ws.on('close', () => {
    const room = ws.room; if (!room) return;
    room.players = room.players.filter(p => p !== ws.player);
    if (!room.players.length) rooms.delete(room.code);
    else { room.turn %= room.players.length; log(room, `${ws.player.name} left.`); publish(room); }
  });
});
server.listen(Number(process.env.PORT) || 3000, '0.0.0.0', () => {
  const port = Number(process.env.PORT) || 3000;
  console.log(`Game ready at http://localhost:${port}`);
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === 'IPv4' && !address.internal) console.log(`Phone on the same Wi-Fi: http://${address.address}:${port}`);
    }
  }
});
