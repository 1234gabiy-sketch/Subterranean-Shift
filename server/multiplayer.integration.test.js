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
