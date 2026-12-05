import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { createWorldSim } from './worldSim.js';
import { FACTION_PRESETS, SIM_CONFIG } from '../shared/spec.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

function sanitizeRoomId(raw) {
  if (!raw || typeof raw !== 'string') return 'main';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'main';
}

function safeResolve(baseDir, relPath) {
  const cleanRel = decodeURIComponent(relPath).replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function resolveStaticCandidates(pathname) {
  if (pathname === '/' || pathname === '/index.html') {
    return [path.join(ROOT_DIR, 'client', 'index.html')];
  }
  if (pathname.startsWith('/client/')) {
    const p = safeResolve(path.join(ROOT_DIR, 'client'), pathname.slice('/client/'.length));
    return p ? [p] : [];
  }
  if (pathname.startsWith('/models/')) {
    const p = safeResolve(path.join(ROOT_DIR, 'client', 'models'), pathname.slice('/models/'.length));
    return p ? [p] : [];
  }
  if (pathname.startsWith('/proto-a/')) {
    const sub = pathname.slice('/proto-a/'.length);
    const p1 = safeResolve(path.join(ROOT_DIR, 'client'), sub);
    const p2 = safeResolve(path.join(ROOT_DIR, 'client', 'proto-a'), sub);
    return [p1, p2].filter(Boolean);
  }
  if (pathname.startsWith('/shared/')) {
    const p = safeResolve(path.join(ROOT_DIR, 'shared'), pathname.slice('/shared/'.length));
    return p ? [p] : [];
  }
  if (pathname.startsWith('/vendor/three/')) {
    const p = safeResolve(path.join(ROOT_DIR, 'node_modules', 'three', 'build'), pathname.slice('/vendor/three/'.length));
    return p ? [p] : [];
  }
  return [];
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendWs(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function createServer(options = {}) {
  const host = options.host ?? process.env.HOST ?? '0.0.0.0';
  const port = options.port ?? Number(process.env.PORT ?? 3080);
  const seed = options.seed ?? 417;
  const tickMs = options.tickMs ?? Math.round(1000 / SIM_CONFIG.TICK_RATE);
  const simStepMs = options.simStepMs ?? Math.round(1000 / SIM_CONFIG.TICK_RATE);
  const heartbeatMs = options.heartbeatMs ?? 15000;

  let clientSeq = 1;
  const rooms = new Map();

  function getPlayersList(room) {
    return [...room.clients.values()].map((c) => ({
      clientId: c.clientId,
      name: c.name,
      factionId: c.factionId,
    }));
  }

  function syncAiOwnership(room, factionId) {
    if (!factionId) return;
    const snap = room.sim.getSnapshot(getPlayersList(room));
    const f = snap.factions.find((x) => x.id === factionId);
    if (!f || !f.deployed) return;
    const hasHuman = [...room.clients.values()].some((c) => c.factionId === factionId);
    if (hasHuman) {
      room.sim.setFactionAi(factionId, false);
    } else if (!room.manualAiOff.has(factionId)) {
      room.sim.setFactionAi(factionId, true);
    }
  }

  function getOrCreateRoom(roomId) {
    const id = sanitizeRoomId(roomId);
    if (rooms.has(id)) return rooms.get(id);

    const sim = createWorldSim({ roomId: id, seed, mode: options.mode ?? '5v5' });
    const room = {
      roomId: id,
      sim,
      clients: new Map(),
      manualAiOff: new Set(),
      interval: null,
    };

    room.interval = setInterval(() => {
      const events = sim.step(simStepMs);
      if (room.clients.size === 0) return;
      const snapshot = sim.getSnapshot(getPlayersList(room));
      const msg = JSON.stringify({ type: 'state', snapshot, events });
      for (const ws of room.clients.keys()) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(msg);
        }
      }
    }, tickMs);
    room.interval.unref?.();

    rooms.set(id, room);
    return room;
  }

  function pickAvailableFaction(room) {
    const taken = new Set([...room.clients.values()].map((c) => c.factionId));
    for (const preset of FACTION_PRESETS) {
      if (!taken.has(preset.id)) return preset.id;
    }
    return FACTION_PRESETS[0].id;
  }

  // Eagerly initialize default main room so /api/health always reflects live state
  getOrCreateRoom('main');

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;

      if (pathname === '/api/health') {
        const mainRoom = rooms.get('main') || [...rooms.values()][0];
        const stats = mainRoom ? mainRoom.sim.getStats() : { tick: 0, agents: 0, timeOfDay: 13.5 };
        let totalClients = 0;
        let totalAgents = 0;
        const roomSummary = [];
        for (const r of rooms.values()) {
          const rs = r.sim.getStats();
          totalClients += r.clients.size;
          totalAgents += rs.agents;
          roomSummary.push({
            roomId: r.roomId,
            clients: r.clients.size,
            agents: rs.agents,
            tick: rs.tick,
          });
        }
        return sendJson(res, 200, {
          ok: true,
          clients: totalClients,
          agents: stats.agents,
          totalAgents,
          tick: stats.tick,
          timeOfDay: stats.timeOfDay,
          rooms: roomSummary,
        });
      }

      const candidates = resolveStaticCandidates(pathname);
      if (candidates.length === 0) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }

      let filePath = null;
      let data = null;
      for (const candidate of candidates) {
        try {
          const stat = await fs.stat(candidate);
          if (stat.isFile()) {
            data = await fs.readFile(candidate);
            filePath = candidate;
            break;
          }
        } catch {
          // try next candidate
        }
      }
      if (!filePath || data === null) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }

      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err?.message || 'Internal Server Error');
    }
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, url);
    });
  });

  wss.on('connection', (ws, _req, url) => {
    const roomId = sanitizeRoomId(url.searchParams.get('room'));
    const room = getOrCreateRoom(roomId);
    const clientId = `c_${clientSeq++}`;
    const rawName = url.searchParams.get('name');
    const name = rawName ? rawName.trim().slice(0, 24) : `指挥官-${clientId}`;

    const requestedFaction = url.searchParams.get('faction');
    const validRequested = FACTION_PRESETS.some((f) => f.id === requestedFaction);
    const factionId = validRequested ? requestedFaction : pickAvailableFaction(room);

    room.sim.deployFaction(factionId);
    const client = { clientId, name, factionId, isAlive: true };
    room.clients.set(ws, client);
    room.manualAiOff.delete(factionId);
    syncAiOwnership(room, factionId);

    const initialSnap = room.sim.getSnapshot(getPlayersList(room));
    sendWs(ws, {
      type: 'welcome',
      clientId,
      roomId: room.roomId,
      factionId,
      playerName: client.name,
      factions: initialSnap.factions,
      snapshot: initialSnap,
      seed,
    });

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return sendWs(ws, { type: 'error', code: 'BAD_JSON', message: '指令 JSON 解析失败' });
      }
      if (!msg || typeof msg !== 'object') return;

      const sim = room.sim;

      // Strict faction spoofing guard
      if (msg.type !== 'join' && msg.type !== 'toggleAi' && msg.type !== 'toggleFactionAi' && msg.factionId && msg.factionId !== client.factionId) {
        return sendWs(ws, { type: 'error', code: 'FORBIDDEN', message: '越权指令：禁止操控非本方阵营' });
      }

      let result = { ok: true };
      switch (msg.type) {
        case 'join': {
          const nextFaction = msg.factionId;
          if (!FACTION_PRESETS.some((f) => f.id === nextFaction)) {
            return sendWs(ws, { type: 'error', code: 'INVALID_FACTION', message: '无效阵营 ID' });
          }
          const incomingName = typeof msg.playerName === 'string' ? msg.playerName : msg.name;
          if (typeof incomingName === 'string' && incomingName.trim()) {
            client.name = incomingName.trim().slice(0, 24);
          }
          const prevFaction = client.factionId;
          client.factionId = nextFaction;
          sim.deployFaction(nextFaction);
          room.manualAiOff.delete(nextFaction);
          syncAiOwnership(room, prevFaction);
          syncAiOwnership(room, nextFaction);
          const snap = sim.getSnapshot(getPlayersList(room));
          sendWs(ws, {
            type: 'joined',
            clientId: client.clientId,
            roomId: room.roomId,
            factionId: nextFaction,
            playerName: client.name,
            factions: snap.factions,
            snapshot: snap,
          });
          return;
        }
        case 'useSlot':
          result = sim.useSlot(client.factionId, msg.agentId, msg.slot ?? msg.slotIndex);
          break;
        case 'setTactic':
          result = sim.setTactic(client.factionId, msg.tactic ?? msg.mode ?? msg.key);
          break;
        case 'castOperation':
          result = sim.castOperation(client.factionId, {
            cardType: msg.cardType,
            agentIds: msg.agentIds,
            target: msg.target,
          });
          break;
        case 'collectDrop':
          result = sim.collectDrop(client.factionId, msg.agentId, msg.dropId);
          break;
        case 'redeploy':
          result = sim.redeploy(client.factionId, msg.agentId);
          break;
        case 'treat':
          result = sim.treat(client.factionId, msg.agentId);
          break;
        case 'triggerSkirmish':
          result = sim.triggerSkirmish(msg.mode);
          for (const c of room.clients.values()) syncAiOwnership(room, c.factionId);
          break;
        case 'setTimeOfDay': {
          const rawHour = msg.hour ?? msg.timeOfDay;
          const hour = rawHour !== undefined && rawHour !== null ? Number(rawHour) : undefined;
          const speed = msg.speed !== undefined && msg.speed !== null ? Number(msg.speed) : undefined;
          result = sim.setTimeOfDay(hour, speed);
          break;
        }
        case 'togglePause':
          result = sim.togglePause(msg.paused);
          break;
        case 'toggleAi':
        case 'toggleFactionAi': {
          const targetFaction = msg.factionId || 'f2';
          if (!FACTION_PRESETS.some((f) => f.id === targetFaction)) {
            return sendWs(ws, { type: 'error', code: 'INVALID_FACTION', message: '无效阵营 ID' });
          }
          const hasHuman = [...room.clients.values()].some((c) => c.factionId === targetFaction);
          if (hasHuman && targetFaction !== client.factionId) {
            return sendWs(ws, { type: 'error', code: 'FORBIDDEN', message: '该阵营已由真人玩家控制' });
          }
          const curSnap = sim.getSnapshot(getPlayersList(room));
          const curF = curSnap.factions.find((f) => f.id === targetFaction);
          const nextAi = typeof msg.isAi === 'boolean' ? msg.isAi : !(curF?.isAi ?? false);
          if (nextAi && !curF?.deployed) {
            sim.deployFaction(targetFaction);
          }
          if (!nextAi) room.manualAiOff.add(targetFaction);
          else room.manualAiOff.delete(targetFaction);
          result = sim.setFactionAi(targetFaction, nextAi);
          break;
        }
        default:
          return sendWs(ws, { type: 'error', code: 'UNKNOWN_CMD', message: `未知指令: ${msg.type}` });
      }

      if (result && result.ok === false) {
        sendWs(ws, {
          type: 'error',
          code: 'REJECTED',
          command: msg.type,
          message: result.error || '操作被服务端拒绝',
        });
      }
    });

    ws.on('close', () => {
      room.clients.delete(ws);
      syncAiOwnership(room, client.factionId);
      if (room.clients.size === 0 && room.roomId !== 'main') {
        clearInterval(room.interval);
        rooms.delete(room.roomId);
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const room of rooms.values()) {
      for (const [ws, client] of room.clients.entries()) {
        if (!client.isAlive) {
          ws.terminate();
          continue;
        }
        client.isAlive = false;
        if (ws.readyState === WebSocket.OPEN) ws.ping();
      }
    }
  }, heartbeatMs);
  heartbeatInterval.unref?.();

  let listening = false;

  async function start() {
    if (listening) return server.address();
    await new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      server.once('error', onError);
      server.listen(port, host, () => {
        server.removeListener('error', onError);
        listening = true;
        resolve();
      });
    });
    return server.address();
  }

  async function close() {
    clearInterval(heartbeatInterval);
    for (const room of rooms.values()) {
      clearInterval(room.interval);
      for (const ws of room.clients.keys()) {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
      }
      room.clients.clear();
    }
    rooms.clear();
    for (const ws of wss.clients) {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    }
    await new Promise((resolve) => wss.close(() => resolve()));
    server.closeAllConnections?.();
    if (listening) {
      await new Promise((resolve) => server.close(() => resolve()));
      listening = false;
    }
  }

  return {
    server,
    wss,
    rooms,
    getRoom: (id = 'main') => rooms.get(sanitizeRoomId(id)),
    start,
    close,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const srv = createServer();
  const addr = await srv.start();
  const displayHost = addr.address === '0.0.0.0' ? 'localhost' : addr.address;
  console.log(`[Epoch City] Server listening on http://${addr.address}:${addr.port}`);
  console.log(`[Epoch City] Local access:  http://${displayHost}:${addr.port}`);
  console.log(`[Epoch City] WebSocket:     ws://${displayHost}:${addr.port}/ws?room=main`);

  const shutdown = async (sig) => {
    console.log(`\n[Epoch City] Received ${sig}, shutting down gracefully...`);
    await srv.close();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
