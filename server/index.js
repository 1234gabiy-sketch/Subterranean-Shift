import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { RoomManager } from './room-manager.js';

const PORT = Number(process.env.PORT || 3001);
const MISSION_POSITIONS = Object.freeze({ 'restore-power': { x: -3.35, z: -12.6 }, 'stabilize-pressure': { x: 3.35, z: -22.6 } });
export function createGateway({ maxPlayers = 4 } = {}) {
  const manager = new RoomManager({ maxPlayers });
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
  const send = (socket, packet) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet)); };
  const broadcastRoom = (room, packet, exceptId = null) => {
    if (!room) return;
    for (const player of room.players.values()) {
      if (player.id === exceptId) continue;
      const socket = clients.get(player.id);
      if (socket) send(socket, packet);
    }
  };
  const broadcastRoomState = room => { if (room) broadcastRoom(room, { type: 'room-state', room: manager.serialize(room) }); };
  const broadcastPublicRooms = () => {
    const packet = { type: 'public-rooms', rooms: manager.publicRooms() };
    for (const socket of clients.values()) send(socket, packet);
  };
  const reportError = (socket, error) => send(socket, { type: 'error', message: error instanceof Error ? error.message : 'Erro inesperado.' });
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
      try { packet = JSON.parse(raw.toString()); }
      catch { reportError(socket, new Error('Mensagem inválida.')); return; }
      try {
        switch (packet.type) {
          case 'list-rooms':
            send(socket, { type: 'public-rooms', rooms: manager.publicRooms() }); break;
          case 'create-room': {
            depart(playerId);
            const room = manager.create(playerId, { name: packet.name, playerName: packet.playerName, isPrivate: packet.isPrivate, avatar: packet.avatar });
            send(socket, { type: 'room-joined', playerId, isHost: true, room: manager.serialize(room) });
            broadcastPublicRooms(); break;
          }
          case 'join-room': {
            depart(playerId);
            const room = manager.join(packet.code, playerId, { name: packet.name, avatar: packet.avatar });
            send(socket, { type: 'room-joined', playerId, isHost: false, room: manager.serialize(room) });
            broadcastRoomState(room); broadcastPublicRooms(); break;
          }
          case 'leave-room':
            depart(playerId); send(socket, { type: 'left-room' }); break;
          case 'set-ready':
            broadcastRoomState(manager.setReady(playerId, packet.ready)); break;
          case 'start-match': {
            const room = manager.startMatch(playerId);
            broadcastRoom(room, { type: 'match-started', room: manager.serialize(room) });
            broadcastRoomState(room); broadcastPublicRooms(); break;
          }
          case 'player-state': {
            const result = manager.updatePlayerState(playerId, packet.state);
            if (result) broadcastRoom(result.room, { type: 'player-state', playerId, name: result.player.name, avatar: result.player.avatar, state: result.player.state }, playerId);
            break;
          }
          case 'monster-state': {
            const room = manager.setMonsterState(playerId, packet.state);
            if (room) broadcastRoom(room, { type: 'monster-state', state: room.monsterState }, playerId);
            break;
          }
          case 'game-event': {
            const room = manager.getRoomForPlayer(playerId);
            if (!room || room.status !== 'playing') break;
            const allowed = new Set(['crusher-trigger', 'sound-pulse', 'stun-request', 'overheat-whistle', 'player-killed', 'mission-complete', 'mission-progress']);
            if (!allowed.has(packet.event)) break;
            const player = manager.getPlayer(playerId);
            const hostOnlyEvents = new Set(['crusher-trigger', 'player-killed', 'mission-progress']);
            if (hostOnlyEvents.has(packet.event) && room.ownerId !== playerId) break;
            let data;
            if (packet.event === 'player-killed') {
              const targetId = String(packet.data?.targetId || '').slice(0, 64);
              if (!targetId || targetId === playerId || !room.players.has(targetId)) break;
              data = { targetId };
            } else if (packet.event === 'mission-complete') {
              const destination = MISSION_POSITIONS[packet.data?.missionId];
              if (!destination || Math.hypot((player?.state?.x || 0) - destination.x, (player?.state?.z || 0) - destination.z) > 4.5) break;
              data = { missionId: packet.data.missionId, x: player.state.x, z: player.state.z };
            } else if (packet.event === 'mission-progress') {
              const missionId = ['restore-power', 'stabilize-pressure'].includes(packet.data?.missionId) ? packet.data.missionId : '';
              if (!missionId) break;
              data = { missionId };
            } else data = player?.state || {};
            broadcastRoom(room, { type: 'game-event', event: packet.event, data }, packet.event === 'mission-progress' ? playerId : null); break;
          }
          default:
            reportError(socket, new Error('Comando desconhecido.'));
        }
      } catch (error) { reportError(socket, error); }
    });
    socket.on('close', () => { clients.delete(playerId); depart(playerId); });
    socket.on('error', () => { clients.delete(playerId); depart(playerId); });
  });
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) { socket.terminate(); continue; }
      socket.isAlive = false; socket.ping();
    }
  }, 25000);
  heartbeat.unref();
  return {
    httpServer, wss, manager, clients,
    close: async () => {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.terminate();
      await new Promise(resolveClose => wss.close(resolveClose));
      if (httpServer.listening) await new Promise(resolveClose => httpServer.close(resolveClose));
    }
  };
}
const gateway = createGateway();
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  gateway.httpServer.listen(PORT, '0.0.0.0', () => console.log(`Subterranean Shift multiplayer listening on 0.0.0.0:${PORT}`));
}
