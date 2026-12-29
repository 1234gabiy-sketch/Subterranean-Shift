import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { RoomManager } from './room-manager.js';

const PORT = Number(process.env.PORT || 3001);
const manager = new RoomManager({ maxPlayers: 4 });
const clients = new Map();
const httpServer = createServer((request, response) => {
  if (request.url === '/healthz') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, service: 'subterranean-shift-multiplayer', clients: clients.size, rooms: manager.rooms.size }));
    return;
  }
  response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  response.end('Subterranean Shift multiplayer gateway');
});
const wss = new WebSocketServer({ server: httpServer, maxPayload: 16 * 1024 });

function send(socket, packet) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet));
}
function broadcastRoom(room, packet, exceptId = null) {
  if (!room) return;
  for (const player of room.players.values()) {
    if (player.id === exceptId) continue;
    const socket = clients.get(player.id);
    if (socket) send(socket, packet);
  }
}
function broadcastRoomState(room) {
  if (!room) return;
  broadcastRoom(room, { type: 'room-state', room: manager.serialize(room) });
}
function broadcastPublicRooms() {
  const packet = { type: 'public-rooms', rooms: manager.publicRooms() };
  for (const socket of clients.values()) send(socket, packet);
}
function reportError(socket, error) {
  send(socket, { type: 'error', message: error instanceof Error ? error.message : 'Erro inesperado.' });
}
function depart(playerId) {
  const result = manager.leave(playerId);
  if (!result) return;
  if (result.room) {
    broadcastRoom(result.room, { type: 'player-left', playerId });
    broadcastRoomState(result.room);
  }
  broadcastPublicRooms();
}

wss.on('connection', socket => {
  const playerId = randomUUID();
  clients.set(playerId, socket);
  socket.isAlive = true;
  socket.on('pong', () => { socket.isAlive = true; });
  send(socket, { type: 'welcome', playerId });

  socket.on('message', raw => {
    let packet;
    try {
      packet = JSON.parse(raw.toString());
    } catch {
      reportError(socket, new Error('Mensagem inválida.'));
      return;
    }
    try {
      switch (packet.type) {
        case 'list-rooms':
          send(socket, { type: 'public-rooms', rooms: manager.publicRooms() });
          break;
        case 'create-room': {
          const room = manager.create(playerId, { name: packet.name, playerName: packet.playerName, isPrivate: packet.isPrivate, avatar: packet.avatar });
          send(socket, { type: 'room-joined', playerId, isHost: true, room: manager.serialize(room) });
          broadcastPublicRooms();
          break;
        }
        case 'join-room': {
          const room = manager.join(packet.code, playerId, { name: packet.name, avatar: packet.avatar });
          send(socket, { type: 'room-joined', playerId, isHost: false, room: manager.serialize(room) });
          broadcastRoomState(room);
          broadcastPublicRooms();
          break;
        }
        case 'leave-room': {
          depart(playerId);
          send(socket, { type: 'left-room' });
          break;
        }
        case 'set-ready': {
          const room = manager.setReady(playerId, packet.ready);
          broadcastRoomState(room);
          break;
        }
        case 'start-match': {
          const room = manager.startMatch(playerId);
          broadcastRoom(room, { type: 'match-started', room: manager.serialize(room) });
          broadcastRoomState(room);
          broadcastPublicRooms();
          break;
        }
        case 'player-state': {
          const result = manager.updatePlayerState(playerId, packet.state);
          if (result) {
            broadcastRoom(result.room, {
              type: 'player-state',
              playerId,
              name: result.player.name,
              avatar: result.player.avatar,
              state: result.player.state
            }, playerId);
          }
          break;
        }
        case 'monster-state': {
          const room = manager.setMonsterState(playerId, packet.state);
          if (room) {
            broadcastRoom(room, { type: 'monster-state', state: room.monsterState }, playerId);
          }
          break;
        }
        case 'game-event': {
          const room = manager.getRoomForPlayer(playerId);
          const allowed = new Set(['crusher-trigger', 'sound-pulse', 'stun-request', 'overheat-whistle', 'player-killed']);
          if (room?.status === 'playing' && allowed.has(packet.event)) {
            const player = manager.getPlayer(playerId);
            const data = packet.event === 'player-killed'
              ? { targetId: String(packet.data?.targetId || '').slice(0, 64) }
              : (player?.state || {});
            broadcastRoom(room, { type: 'game-event', event: packet.event, data });
          }
          break;
        }
        default:
          reportError(socket, new Error('Comando desconhecido.'));
      }
    } catch (error) {
      reportError(socket, error);
    }
  });

  socket.on('close', () => {
    clients.delete(playerId);
    depart(playerId);
  });
  socket.on('error', () => {
    clients.delete(playerId);
    depart(playerId);
  });
});

const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, 25000);
heartbeat.unref();

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Subterranean Shift multiplayer listening on 0.0.0.0:${PORT}`);
});
