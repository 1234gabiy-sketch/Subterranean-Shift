import { randomInt } from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const cleanName = (value, fallback = 'Operador') =>
  String(value || fallback).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 24) || fallback;
const cleanAvatar = (avatar = {}) => {
  const colors = new Set(['#69776b', '#65727b', '#8a6547', '#77727d', '#aaa18a']);
  const suits = new Set(['utility', 'heavy', 'hazmat']);
  return {
    color: colors.has(avatar.color) ? avatar.color : '#69776b',
    suit: suits.has(avatar.suit) ? avatar.suit : 'utility'
  };
};
const finite = (value, min, max, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

export class RoomManager {
  constructor({ maxPlayers = 4, codeLength = 6, random = randomInt } = {}) {
    this.maxPlayers = maxPlayers;
    this.codeLength = codeLength;
    this.random = random;
    this.rooms = new Map();
    this.playerRooms = new Map();
  }

  makeCode() {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      let code = '';
      for (let i = 0; i < this.codeLength; i += 1) {
        code += CODE_ALPHABET[this.random(CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Não foi possível gerar um código de sala único.');
  }

  create(playerId, { name, playerName, isPrivate = false, avatar } = {}) {
    if (!playerId) throw new Error('Identificador de operador inválido.');
    this.leave(playerId);
    const code = this.makeCode();
    const room = {
      code,
      name: cleanName(name, 'Turno de Contenção'),
      isPrivate: Boolean(isPrivate),
      maxPlayers: this.maxPlayers,
      ownerId: playerId,
      status: 'waiting',
      players: new Map(),
      monsterState: null,
      createdAt: Date.now()
    };
    room.players.set(playerId, {
      id: playerId,
      name: cleanName(playerName),
      avatar: cleanAvatar(avatar),
      ready: true,
      state: { x: 0, y: 0, z: 0, yaw: 0, crouched: false, hidden: false, sprinting: false }
    });
    this.rooms.set(code, room);
    this.playerRooms.set(playerId, code);
    return room;
  }

  join(codeInput, playerId, { name, avatar } = {}) {
    if (!playerId) throw new Error('Identificador de operador inválido.');
    this.leave(playerId);
    const code = String(codeInput || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) throw new Error('Sala não encontrada. Confirma o código.');
    if (room.status !== 'waiting') throw new Error('Esta sessão já começou.');
    if (room.players.size >= room.maxPlayers) throw new Error('Esta sala está cheia.');
    room.players.set(playerId, {
      id: playerId,
      name: cleanName(name),
      avatar: cleanAvatar(avatar),
      ready: false,
      state: { x: 0, y: 0, z: 0, yaw: 0, crouched: false, hidden: false, sprinting: false }
    });
    this.playerRooms.set(playerId, code);
    return room;
  }

  leave(playerId) {
    const code = this.playerRooms.get(playerId);
    if (!code) return null;
    const room = this.rooms.get(code);
    this.playerRooms.delete(playerId);
    if (!room) return null;
    const removed = room.players.delete(playerId);
    let promotedTo = null;
    if (room.players.size === 0) {
      this.rooms.delete(code);
    } else if (room.ownerId === playerId) {
      const next = room.players.values().next().value;
      room.ownerId = next.id;
      next.ready = true;
      promotedTo = next.id;
    }
    return { code, room: this.rooms.get(code) || null, removed, promotedTo };
  }

  setReady(playerId, ready) {
    const room = this.getRoomForPlayer(playerId);
    if (!room || room.status !== 'waiting') throw new Error('Não estás numa sala à espera.');
    const player = room.players.get(playerId);
    player.ready = Boolean(ready);
    return room;
  }

  startMatch(playerId) {
    const room = this.getRoomForPlayer(playerId);
    if (!room) throw new Error('Não estás numa sala.');
    if (room.ownerId !== playerId) throw new Error('Só o anfitrião pode iniciar o turno.');
    if (room.status !== 'waiting') throw new Error('O turno já começou.');
    if (room.players.size < 2) throw new Error('São necessários pelo menos dois operadores.');
    if (![...room.players.values()].every(player => player.ready)) {
      throw new Error('Todos os operadores têm de estar prontos.');
    }
    room.status = 'playing';
    return room;
  }

  updatePlayerState(playerId, state = {}) {
    const room = this.getRoomForPlayer(playerId);
    if (!room) return null;
    const player = room.players.get(playerId);
    player.state = {
      x: finite(state.x, -100, 100),
      y: finite(state.y, -10, 20),
      z: finite(state.z, -100, 100),
      yaw: finite(state.yaw, -Math.PI * 4, Math.PI * 4),
      crouched: Boolean(state.crouched),
      hidden: Boolean(state.hidden),
      sprinting: Boolean(state.sprinting)
    };
    if (state.avatar) player.avatar = cleanAvatar(state.avatar);
    return { room, player };
  }

  setMonsterState(playerId, state = {}) {
    const room = this.getRoomForPlayer(playerId);
    if (!room || room.ownerId !== playerId || room.status !== 'playing') return null;
    room.monsterState = {
      x: finite(state.x, -100, 100),
      y: finite(state.y, -10, 20),
      z: finite(state.z, -100, 100),
      yaw: finite(state.yaw, -Math.PI * 4, Math.PI * 4),
      state: ['patrol', 'investigate', 'chase', 'swim', 'stunned', 'dead'].includes(state.state) ? state.state : 'patrol',
      dead: Boolean(state.dead),
      crusherUsed: Boolean(state.crusherUsed)
    };
    return room;
  }

  getRoomForPlayer(playerId) {
    const code = this.playerRooms.get(playerId);
    return code ? this.rooms.get(code) || null : null;
  }

  getPlayer(playerId) {
    const room = this.getRoomForPlayer(playerId);
    return room?.players.get(playerId) || null;
  }

  serialize(room) {
    if (!room) return null;
    return {
      code: room.code,
      name: room.name,
      isPrivate: room.isPrivate,
      maxPlayers: room.maxPlayers,
      ownerId: room.ownerId,
      status: room.status,
      monsterState: room.monsterState,
      players: [...room.players.values()].map(player => ({
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        ready: player.ready,
        state: player.state
      }))
    };
  }

  publicRooms() {
    return [...this.rooms.values()]
      .filter(room => !room.isPrivate && room.status === 'waiting')
      .map(room => ({
        code: room.code,
        name: room.name,
        players: room.players.size,
        maxPlayers: room.maxPlayers
      }));
  }
}
