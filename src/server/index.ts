import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { GameRoom } from './GameRoom';
import { AvatarConfig, MAP_OPTIONS, MapId, PlayerInput } from '../shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_ORIGINS = new Set([
  'https://blast-arena-3d.onrender.com',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'http://localhost:3001',
  'http://localhost:5173',
]);
const VALID_MAP_IDS = new Set<MapId>(MAP_OPTIONS.map((m) => m.id));
const MAX_ROOMS = 100;

const app = express();
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 16 * 1024,
  cors: {
    origin: (origin, callback) => {
      if (!origin || ALLOWED_ORIGINS.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed'));
      }
    },
  },
});

const rooms = new Map<string, GameRoom>();
const socketRoomMap = new Map<string, string>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

io.on('connection', (socket) => {
  let lastRoomCreate = 0;
  let inputCount = 0;
  let shootCount = 0;
  let rateWindowStart = Date.now();

  const checkRate = (type: 'input' | 'shoot'): boolean => {
    const now = Date.now();
    if (now - rateWindowStart >= 1000) {
      rateWindowStart = now;
      inputCount = 0;
      shootCount = 0;
    }
    if (type === 'input') return ++inputCount <= 75;
    return ++shootCount <= 20;
  };

  socket.on('room:join', (payload: { roomCode?: unknown; name?: unknown; avatar?: Partial<AvatarConfig> }) => {
    if (!payload || typeof payload !== 'object') return;
    const prev = socketRoomMap.get(socket.id);
    if (prev && rooms.has(prev)) {
      const r = rooms.get(prev)!;
      r.removePlayer(socket.id);
      socket.leave(prev);
      if (r.humanCount === 0) {
        r.stopLoop();
        rooms.delete(prev);
      }
    }

    const rawCode = typeof payload.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
    let code = /^[A-Z0-9]{4}$/.test(rawCode) ? rawCode : '';
    if (!code) {
      const open = Array.from(rooms.values()).find((r) => r.humanCount < 8);
      if (open) {
        code = open.roomCode;
      } else if (rooms.size < MAX_ROOMS) {
        code = generateRoomCode();
      } else {
        return;
      }
    }

    let room = rooms.get(code);
    if (!room) {
      if (rooms.size >= MAX_ROOMS) return;
      room = new GameRoom(code, socket.id, io);
      rooms.set(code, room);
    }

    socket.join(code);
    socketRoomMap.set(socket.id, code);
    const name = typeof payload.name === 'string' ? payload.name : 'Striker';
    room.addHumanPlayer(socket.id, name, payload.avatar);
  });

  socket.on('room:create', (payload: { name?: unknown; avatar?: Partial<AvatarConfig> }) => {
    if (!payload || typeof payload !== 'object') return;
    const now = Date.now();
    if (now - lastRoomCreate < 2000 || rooms.size >= MAX_ROOMS) return;
    lastRoomCreate = now;

    const code = generateRoomCode();
    const room = new GameRoom(code, socket.id, io);
    rooms.set(code, room);
    socket.join(code);
    socketRoomMap.set(socket.id, code);
    const name = typeof payload.name === 'string' ? payload.name : 'Striker';
    room.addHumanPlayer(socket.id, name, payload.avatar);
  });

  socket.on('avatar:update', (avatar: AvatarConfig) => {
    if (!avatar || typeof avatar !== 'object') return;
    const code = socketRoomMap.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    if (room) room.updateAvatar(socket.id, avatar);
  });

  socket.on('room:fillBots', (fill: boolean) => {
    const code = socketRoomMap.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    if (room && room.hostId === socket.id) room.setFillBots(Boolean(fill));
  });

  socket.on('room:map', (mapId: MapId) => {
    if (!VALID_MAP_IDS.has(mapId)) return;
    const code = socketRoomMap.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    if (room && room.hostId === socket.id) room.setMap(mapId);
  });

  socket.on('game:start', () => {
    const code = socketRoomMap.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    if (room) room.startMatch(socket.id);
  });

  socket.on('player:input', (input: PlayerInput) => {
    if (!input || typeof input !== 'object' || !checkRate('input')) return;
    const code = socketRoomMap.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    if (!room) return;
    const sanitized: PlayerInput = {
      moveX: isFiniteNum(input.moveX) ? Math.max(-1, Math.min(1, input.moveX)) : 0,
      moveZ: isFiniteNum(input.moveZ) ? Math.max(-1, Math.min(1, input.moveZ)) : 0,
      aimYaw: isFiniteNum(input.aimYaw) ? input.aimYaw : 0,
      aimPitch: isFiniteNum(input.aimPitch) ? Math.max(-1.2, Math.min(1.2, input.aimPitch)) : 0,
      jump: Boolean(input.jump),
      sprint: Boolean(input.sprint),
      shoot: Boolean(input.shoot),
      reload: Boolean(input.reload),
      activeSlot: input.activeSlot === 0 || input.activeSlot === 1 ? input.activeSlot : undefined,
      throwGrenade:
        input.throwGrenade === 'frag' || input.throwGrenade === 'flash' || input.throwGrenade === 'sticky'
          ? input.throwGrenade
          : undefined,
      useMedkit: Boolean(input.useMedkit),
    };
    room.handleInput(socket.id, sanitized);
  });

  socket.on('player:shoot', (payload: { aimYaw: number; aimPitch: number }) => {
    if (!payload || typeof payload !== 'object' || !checkRate('shoot')) return;
    if (!isFiniteNum(payload.aimYaw) || !isFiniteNum(payload.aimPitch)) return;
    const code = socketRoomMap.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    if (room) room.handleInstantShoot(socket.id, payload.aimYaw, payload.aimPitch);
  });

  socket.on('disconnect', () => {
    const code = socketRoomMap.get(socket.id);
    socketRoomMap.delete(socket.id);
    if (code && rooms.has(code)) {
      const room = rooms.get(code)!;
      room.removePlayer(socket.id);
      if (room.humanCount === 0) {
        room.stopLoop();
        rooms.delete(code);
      }
    }
  });
});

const clientDist = path.resolve(__dirname, '../../dist/client');
app.use(express.static(clientDist));

const PORT = process.env.PORT ? Number(process.env.PORT) : 3001;
server.listen(PORT, () => {
  console.log(`Blast Arena 3D running on http://localhost:${PORT}`);
});
