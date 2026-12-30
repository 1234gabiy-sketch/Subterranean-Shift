import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createGateway } from './index.js';
function client(url) {
  const ws = new WebSocket(url), messages = [], waiters = [];
  ws.on('message', raw => {
    const packet = JSON.parse(raw.toString()); messages.push(packet);
    for (let i=waiters.length-1;i>=0;i--) {
      const w=waiters[i];
      if(w.predicate(packet)){waiters.splice(i,1);clearTimeout(w.timer);w.resolve(packet);}
    }
  });
  const waitFor=(predicate,timeout=3500)=>{
    const existing=messages.find(predicate); if(existing)return Promise.resolve(existing);
    return new Promise((resolve,reject)=>{
      const w={predicate,resolve,timer:null};
      w.timer=setTimeout(()=>{const i=waiters.indexOf(w);if(i>=0)waiters.splice(i,1);reject(new Error('Timeout WebSocket'));},timeout);
      waiters.push(w);
    });
  };
  return {ws,messages,waitFor};
}
test('dois clientes reais comunicam: sala, prontidão, arranque, posições e missões',async()=>{
  const gateway=createGateway();
  await new Promise(resolve=>gateway.httpServer.listen(0,'127.0.0.1',resolve));
  const address=gateway.httpServer.address(),url=`ws://127.0.0.1:${address.port}`;
  const a=client(url),b=client(url);
  try{
    const [welcomeA,welcomeB]=await Promise.all([a.waitFor(p=>p.type==='welcome'),b.waitFor(p=>p.type==='welcome')]);
    assert.ok(welcomeA.playerId);
    a.ws.send(JSON.stringify({type:'create-room',name:'Teste Coop',playerName:'A'}));
    const joinedA=await a.waitFor(p=>p.type==='room-joined');
    b.ws.send(JSON.stringify({type:'join-room',code:joinedA.room.code.toLowerCase(),name:'B'}));
    await b.waitFor(p=>p.type==='room-joined');
    await a.waitFor(p=>p.type==='room-state'&&p.room.players.length===2);
    b.ws.send(JSON.stringify({type:'set-ready',ready:true}));
    await a.waitFor(p=>p.type==='room-state'&&p.room.players.every(player=>player.ready));
    a.ws.send(JSON.stringify({type:'start-match'}));
    await Promise.all([a.waitFor(p=>p.type==='match-started'),b.waitFor(p=>p.type==='match-started')]);
    b.ws.send(JSON.stringify({type:'player-state',state:{x:-3.35,y:0.6,z:-12.6,yaw:0}}));
    const relay=await a.waitFor(p=>p.type==='player-state'&&p.playerId===welcomeB.playerId);
    assert.equal(relay.state.x,-3.35);
    b.ws.send(JSON.stringify({type:'game-event',event:'mission-complete',data:{missionId:'restore-power'}}));
    const request=await a.waitFor(p=>p.type==='game-event'&&p.event==='mission-complete');
    assert.equal(request.data.missionId,'restore-power'); assert.equal(request.data.z,-12.6);
    a.ws.send(JSON.stringify({type:'game-event',event:'mission-progress',data:{missionId:'restore-power'}}));
    const progress=await b.waitFor(p=>p.type==='game-event'&&p.event==='mission-progress');
    assert.equal(progress.data.missionId,'restore-power');
    const health=await fetch(`http://127.0.0.1:${address.port}/healthz`).then(r=>r.json());
    assert.equal(health.ok,true); assert.equal(health.clients,2);
  }finally{a.ws.terminate();b.ws.terminate();await gateway.close();}
});

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('convidado não pode forçar morte, prensa nem anunciar progresso',async()=>{
 const gateway=createGateway();await new Promise(r=>gateway.httpServer.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${gateway.httpServer.address().port}`;
 const host=client(url),guest=client(url);
 try{
  await Promise.all([host.waitFor(p=>p.type==='welcome'),guest.waitFor(p=>p.type==='welcome')]);
  host.ws.send(JSON.stringify({type:'create-room',name:'Autoridade'}));const joined=await host.waitFor(p=>p.type==='room-joined');
  guest.ws.send(JSON.stringify({type:'join-room',code:joined.room.code,name:'Convidado'}));await guest.waitFor(p=>p.type==='room-joined');
  await host.waitFor(p=>p.type==='room-state'&&p.room.players.length===2);guest.ws.send(JSON.stringify({type:'set-ready',ready:true}));
  await host.waitFor(p=>p.type==='room-state'&&p.room.players.every(p=>p.ready));host.ws.send(JSON.stringify({type:'start-match'}));
  await Promise.all([host.waitFor(p=>p.type==='match-started'),guest.waitFor(p=>p.type==='match-started')]);
  const before=host.messages.length;
  guest.ws.send(JSON.stringify({type:'game-event',event:'crusher-trigger'}));
  guest.ws.send(JSON.stringify({type:'game-event',event:'player-killed',data:{targetId:joined.playerId}}));
  guest.ws.send(JSON.stringify({type:'game-event',event:'mission-progress',data:{missionId:'restore-power'}}));
  await pause(80);assert.equal(host.messages.slice(before).filter(p=>p.type==='game-event').length,0);
  host.ws.send(JSON.stringify({type:'game-event',event:'mission-progress',data:{missionId:'restore-power'}}));
  await guest.waitFor(p=>p.type==='game-event'&&p.event==='mission-progress');
 }finally{host.ws.terminate();guest.ws.terminate();await gateway.close();}
});
test('servidor rejeita missão à distância e aceita terminal próximo',async()=>{
 const gateway=createGateway();await new Promise(r=>gateway.httpServer.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${gateway.httpServer.address().port}`;
 const host=client(url),guest=client(url);
 try{
  await Promise.all([host.waitFor(p=>p.type==='welcome'),guest.waitFor(p=>p.type==='welcome')]);
  host.ws.send(JSON.stringify({type:'create-room',name:'Missões'}));const joined=await host.waitFor(p=>p.type==='room-joined');
  guest.ws.send(JSON.stringify({type:'join-room',code:joined.room.code,name:'B'}));await guest.waitFor(p=>p.type==='room-joined');
  await host.waitFor(p=>p.type==='room-state'&&p.room.players.length===2);guest.ws.send(JSON.stringify({type:'set-ready',ready:true}));
  await host.waitFor(p=>p.type==='room-state'&&p.room.players.every(p=>p.ready));host.ws.send(JSON.stringify({type:'start-match'}));
  await Promise.all([host.waitFor(p=>p.type==='match-started'),guest.waitFor(p=>p.type==='match-started')]);
  guest.ws.send(JSON.stringify({type:'player-state',state:{x:30,z:30}}));await pause(30);
  const before=host.messages.filter(p=>p.type==='game-event'&&p.event==='mission-complete').length;
  guest.ws.send(JSON.stringify({type:'game-event',event:'mission-complete',data:{missionId:'restore-power'}}));await pause(80);
  assert.equal(host.messages.filter(p=>p.type==='game-event'&&p.event==='mission-complete').length,before);
  guest.ws.send(JSON.stringify({type:'player-state',state:{x:-3.35,y:0.6,z:-12.6}}));await pause(30);
  guest.ws.send(JSON.stringify({type:'game-event',event:'mission-complete',data:{missionId:'restore-power'}}));
  await host.waitFor(p=>p.type==='game-event'&&p.event==='mission-complete');
 }finally{host.ws.terminate();guest.ws.terminate();await gateway.close();}
});
test('quatro jogadores entram e o quinto recebe erro de sala cheia',async()=>{
 const gateway=createGateway({maxPlayers:4});await new Promise(r=>gateway.httpServer.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${gateway.httpServer.address().port}`;
 const players=Array.from({length:5},()=>client(url));
 try{
  await Promise.all(players.map(p=>p.waitFor(m=>m.type==='welcome')));players[0].ws.send(JSON.stringify({type:'create-room',name:'Quatro'}));
  const joined=await players[0].waitFor(m=>m.type==='room-joined');
  for(let i=1;i<4;i++){players[i].ws.send(JSON.stringify({type:'join-room',code:joined.room.code,name:`P${i}`}));await players[i].waitFor(m=>m.type==='room-joined');}
  players[4].ws.send(JSON.stringify({type:'join-room',code:joined.room.code,name:'Extra'}));const error=await players[4].waitFor(m=>m.type==='error');
  assert.match(error.message,/cheia/);assert.equal(gateway.manager.rooms.get(joined.room.code).players.size,4);
 }finally{for(const p of players)p.ws.terminate();await gateway.close();}
});
test('ao sair o anfitrião transfere autoridade ao próximo jogador',async()=>{
 const gateway=createGateway();await new Promise(r=>gateway.httpServer.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${gateway.httpServer.address().port}`;
 const host=client(url),guest=client(url);
 try{
  await Promise.all([host.waitFor(p=>p.type==='welcome'),guest.waitFor(p=>p.type==='welcome')]);host.ws.send(JSON.stringify({type:'create-room',name:'Transferência'}));
  const joined=await host.waitFor(p=>p.type==='room-joined');guest.ws.send(JSON.stringify({type:'join-room',code:joined.room.code,name:'Novo anfitrião'}));
  await guest.waitFor(p=>p.type==='room-joined');await host.waitFor(p=>p.type==='room-state'&&p.room.players.length===2);
  host.ws.terminate();const state=await guest.waitFor(p=>p.type==='room-state'&&p.room.ownerId!==joined.playerId);
  assert.equal(state.room.players.length,1);assert.equal(state.room.players[0].ready,true);
 }finally{guest.ws.terminate();await gateway.close();}
});
