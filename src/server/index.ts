import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { GameRoom } from './GameRoom';
import { AvatarConfig, MapId, PlayerInput } from '../shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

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

io.on('connection', (socket) => {
  socket.on('room:join', (payload: { roomCode?: string; name?: string; avatar?: Partial<AvatarConfig> }) => {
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

    let code = (payload.roomCode || '').trim().toUpperCase();
    if (!code) {
      const open = Array.from(rooms.values()).find((r) => r.humanCount < 8);
      code = open ? open.roomCode : generateRoomCode();
    }

    let room = rooms.get(code);
    if (!room) {
      room = new GameRoom(code, socket.id, io);
      rooms.set(code, room);
    }

    socket.join(code);
    socketRoomMap.set(socket.id, code);
    room.addHumanPlayer(socket.id, payload.name || 'Striker', payload.avatar);
  });

  socket.on('room:create', (payload: { name?: string; avatar?: Partial<AvatarConfig> }) => {
    const code = generateRoomCode();
    const room = new GameRoom(code, socket.id, io);
    rooms.set(code, room);
    socket.join(code);
    socketRoomMap.set(socket.id, code);
    room.addHumanPlayer(socket.id, payload.name || 'Striker', payload.avatar);
  });

  socket.on('avatar:update', (avatar: AvatarConfig) => {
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
    const code = socketRoomMap.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    if (room) room.handleInput(socket.id, input);
  });

  socket.on('player:shoot', (payload: { aimYaw: number; aimPitch: number }) => {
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
