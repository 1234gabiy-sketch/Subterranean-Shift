import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from './room-manager.js';

function setup() {
  let index = 0;
  const manager = new RoomManager({ random: max => (index++ % max) });
  return manager;
}

test('1. cria uma sala com código único e anfitrião pronto', () => {
  const manager = setup();
  const room = manager.create('p1', { name: 'Equipa Alfa' });
  assert.match(room.code, /^[A-Z2-9]{6}$/);
  assert.equal(room.ownerId, 'p1');
  assert.equal(manager.getPlayer('p1').ready, true);
  assert.equal(manager.publicRooms().length, 1);
});

test('2. entrada por código ignora maiúsculas/minúsculas e cria operador sem prontidão', () => {
  const manager = setup();
  const room = manager.create('p1', { name: 'Alfa' });
  manager.join(room.code.toLowerCase(), 'p2', { name: 'Beta' });
  assert.equal(manager.getRoomForPlayer('p2').code, room.code);
  assert.equal(manager.getPlayer('p2').ready, false);
  assert.equal(room.players.size, 2);
});

test('3. recusa salas cheias e códigos inexistentes', () => {
  const manager = new RoomManager({ maxPlayers: 2 });
  const room = manager.create('p1', {});
  manager.join(room.code, 'p2', {});
  assert.throws(() => manager.join(room.code, 'p3', {}), /cheia/);
  assert.throws(() => manager.join('ZZZZZZ', 'p4', {}), /não encontrada/);
});

test('4. só inicia com dois ou mais operadores e todos prontos', () => {
  const manager = setup();
  const room = manager.create('p1', {});
  assert.throws(() => manager.startMatch('p1'), /dois operadores/);
  manager.join(room.code, 'p2', {});
  assert.throws(() => manager.startMatch('p1'), /prontos/);
  manager.setReady('p2', true);
  assert.equal(manager.startMatch('p1').status, 'playing');
  assert.throws(() => manager.startMatch('p2'), /anfitrião/);
});

test('5. ao sair o anfitrião, promove outro operador; elimina salas vazias', () => {
  const manager = setup();
  const room = manager.create('p1', {});
  manager.join(room.code, 'p2', {});
  const result = manager.leave('p1');
  assert.equal(result.promotedTo, 'p2');
  assert.equal(result.room.ownerId, 'p2');
  assert.equal(result.room.players.get('p2').ready, true);
  manager.leave('p2');
  assert.equal(manager.rooms.size, 0);
});

test('salas privadas não aparecem na procura pública',()=>{const m=setup();m.create('p1',{name:'Privada',isPrivate:true});assert.equal(m.publicRooms().length,0);});
test('nome e avatar são limpos antes de guardar',()=>{const m=setup();m.create('p1',{playerName:'<b>Hacker</b>',avatar:{color:'#ff00ff',suit:'face'}});const p=m.getPlayer('p1');assert.equal(p.name,'bHacker/b');assert.deepEqual(p.avatar,{color:'#69776b',suit:'utility'});});
test('posições inválidas são saneadas e ficam dentro dos limites',()=>{const m=setup();m.create('p1',{});m.updatePlayerState('p1',{x:999,y:Infinity,z:-999,yaw:NaN,sprinting:true});const s=m.getPlayer('p1').state;assert.equal(s.x,100);assert.equal(s.y,0);assert.equal(s.z,-100);assert.equal(s.yaw,0);assert.equal(s.sprinting,true);});
test('só o anfitrião consegue atualizar o estado do monstro',()=>{const m=setup(),r=m.create('p1',{});m.join(r.code,'p2',{});m.setReady('p2',true);m.startMatch('p1');assert.equal(m.setMonsterState('p2',{x:9}),null);assert.equal(m.setMonsterState('p1',{x:9}).monsterState.x,9);});
test('não aceita prontidão depois de a partida arrancar',()=>{const m=setup(),r=m.create('p1',{});m.join(r.code,'p2',{});m.setReady('p2',true);m.startMatch('p1');assert.throws(()=>m.setReady('p2',false),/à espera/);});
test('não permite entrar numa sala que já começou',()=>{const m=setup(),r=m.create('p1',{});m.join(r.code,'p2',{});m.setReady('p2',true);m.startMatch('p1');assert.throws(()=>m.join(r.code,'p3',{}),/já começou/);});
test('sair de um jogador que não pertence a sala não altera a sala',()=>{const m=setup(),r=m.create('p1',{});assert.equal(m.leave('missing'),null);assert.equal(r.players.size,1);});
test('o anfitrião conserva a sala se for um convidado a sair',()=>{const m=setup(),r=m.create('p1',{});m.join(r.code,'p2',{});m.leave('p2');assert.equal(r.ownerId,'p1');assert.equal(r.players.size,1);});
