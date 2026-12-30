import * as THREE from 'three';
import { sanitizeSettings } from './game-settings.js';

const ROOM_SCREENS = ['menu-screen','lobby-screen','waiting-screen','avatar-screen','settings-screen','pause-screen'];
const DEFAULT_AVATAR = { color:'#69776b', suit:'utility' };
const ALLOWED_COLORS = new Set(['#69776b','#65727b','#8a6547','#77727d','#aaa18a']);
const ALLOWED_SUITS = new Set(['utility','heavy','hazmat']);

function readStored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}
export function normalizePlayerStatePayload(value = {}) {
  const source = value && value.state && typeof value.state === 'object' ? value.state : value;
  const finite = number => Number.isFinite(Number(number)) ? Number(number) : 0;
  return {
    x: finite(source.x), y: finite(source.y), z: finite(source.z), yaw: finite(source.yaw),
    crouched: Boolean(source.crouched), hidden: Boolean(source.hidden), sprinting: Boolean(source.sprinting),
    avatar: cleanAvatar(source.avatar)
  };
}
function cleanAvatar(value = {}) {
  return {
    color: ALLOWED_COLORS.has(value.color) ? value.color : DEFAULT_AVATAR.color,
    suit: ALLOWED_SUITS.has(value.suit) ? value.suit : DEFAULT_AVATAR.suit
  };
}
function facelessAvatar(config = DEFAULT_AVATAR) {
  const group = new THREE.Group();
  const color = cleanAvatar(config).color;
  const suit = cleanAvatar(config).suit;
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness:0.88, metalness:0.12 });
  const dark = new THREE.MeshStandardMaterial({ color:0x151b1b, roughness:0.52, metalness:0.42 });
  const helmetMat = new THREE.MeshStandardMaterial({ color:0x242b2a, roughness:0.36, metalness:0.55 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.31, suit==='heavy'?0.78:0.68, 4, 8), bodyMat);
  torso.position.y = 1.0; torso.castShadow = true; group.add(torso);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(suit==='heavy'?0.32:0.29, 12, 10), helmetMat);
  helmet.scale.set(1,1.14,0.98); helmet.position.y = 1.82; helmet.castShadow = true; group.add(helmet);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.25,0.07,6,14),dark);
  collar.rotation.x=Math.PI/2; collar.position.y=1.46; group.add(collar);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42,0.52,0.23),dark);
  pack.position.set(0,1.08,0.34); group.add(pack);
  const legs=[];
  for (const side of [-1,1]) {
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(suit==='heavy'?0.22:0.18,8,7),bodyMat);
    shoulder.position.set(side*(suit==='heavy'?0.4:0.38),1.28,0); group.add(shoulder);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12,0.42,3,6),dark);
    leg.position.set(side*0.16,0.36,0); group.add(leg); legs.push(leg);
  }
  group.userData.legs=legs;
  // Cabeça: capacete opaco totalmente liso, sem olhos, nariz, boca, visor ou marcas faciais.
  return group;
}

export function setupMultiplayerUI({
  scene, getAvatar = () => DEFAULT_AVATAR, setAvatar = () => {},
  onStart = () => {}, onGameEvent = () => {}, onMonsterState = () => {},
  onSettings = () => {}
}) {
  const url = import.meta.env.VITE_MULTIPLAYER_URL ||
    ((location.hostname === 'localhost' || location.hostname === '127.0.0.1')
      ? 'ws://localhost:3001'
      : 'wss://subterranean-shift-server-twes.onrender.com');
  let socket = null;
  let playerId = null;
  let room = null;
  let host = false;
  let reconnectDelay = 1800;
  let closedByUser = false;
  let settingsReturnScreen = 'menu-screen';
  const remotes = new Map();

  const el = id => document.getElementById(id);
  const disposeAvatar = group => {
    scene.remove(group);
    group.traverse(object => {
      object.geometry?.dispose?.();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => material.dispose());
      }
    });
  };
  const send = (type, payload = {}) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, ...payload }));
  };
  const showScreen = id => {
    for (const name of ROOM_SCREENS) el(name)?.classList.toggle('visible', name === id);
    if (id === 'lobby-screen') send('list-rooms');
  };
  const status = (text, online = false) => {
    if (el('menu-network-status')) {
      el('menu-network-status').textContent = text;
      el('menu-network-status').classList.toggle('online', online);
    }
    if (el('lobby-status') && !room) el('lobby-status').textContent = text;
  };
  const cleanName = () => {
    try { return (localStorage.getItem('ss-operator-name') || 'Operador').slice(0,24); } catch { return 'Operador'; }
  };
  const removeRemote = id => {
    const remote = remotes.get(id);
    if (!remote) return;
    disposeAvatar(remote.group);
    remotes.delete(id);
  };
  const clearRemotes = () => [...remotes.keys()].forEach(removeRemote);
  const setRemote = (id, state = {}, meta = {}) => {
    if (!id || id === playerId) return;
    const avatar = cleanAvatar(meta.avatar || state.avatar || DEFAULT_AVATAR);
    let remote = remotes.get(id);
    if (!remote) {
      const group = facelessAvatar(avatar);
      scene.add(group);
      remote = { group, target: new THREE.Vector3(), yaw:Math.PI, crouched:false, hidden:false, sprinting:false, animationClock:0, avatar };
      remotes.set(id, remote);
    } else if (remote.avatar.color !== avatar.color || remote.avatar.suit !== avatar.suit) {
      disposeAvatar(remote.group);
      remote.group = facelessAvatar(avatar);
      scene.add(remote.group);
      remote.avatar = avatar;
    }
    remote.target.set(Number(state.x)||0,0,Number(state.z)||0);
    remote.yaw = (Number(state.yaw)||0) + Math.PI;
    remote.crouched = Boolean(state.crouched);
    remote.hidden = Boolean(state.hidden);
    remote.sprinting = Boolean(state.sprinting);
  };
  const syncRoomPlayers = players => {
    const seen = new Set();
    for (const player of players || []) {
      if (player.id === playerId) continue;
      seen.add(player.id);
      setRemote(player.id, player.state || {}, player);
    }
    for (const id of remotes.keys()) if (!seen.has(id)) removeRemote(id);
  };
  const updateRoomUI = () => {
    if (!room) return;
    el('waiting-room-name').textContent = room.name || 'SALA DE EQUIPA';
    el('waiting-room-code').textContent = room.code;
    const players = room.players || [];
    el('player-count').textContent = `${players.length} / ${room.maxPlayers || 4}`;
    const mine = players.find(player => player.id === playerId);
    const allReady = players.length >= 2 && players.every(player => player.ready);
    el('ready-button').textContent = mine?.ready ? 'CANCELAR PRONTIDÃO' : 'ESTOU PRONTO';
    el('start-match-button').disabled = !host || !allReady || room.status === 'playing';
    el('start-match-button').textContent = host ? 'INICIAR TURNO' : 'À ESPERA DO ANFITRIÃO';
    el('waiting-status').textContent = players.length < 2
      ? 'Falta pelo menos mais um operador.'
      : allReady ? 'Equipa pronta. O anfitrião pode iniciar.' : 'Todos os operadores têm de confirmar prontidão.';
    const list = el('waiting-player-list');
    list.replaceChildren();
    for (const player of players) {
      const row = document.createElement('div'); row.className = 'waiting-player';
      const dot = document.createElement('span'); dot.className = 'player-dot'; dot.style.background = player.avatar?.color || DEFAULT_AVATAR.color;
      const name = document.createElement('strong'); name.textContent = player.name || 'Operador';
      const role = document.createElement('small');
      role.textContent = player.id === room.ownerId ? 'ANFITRIÃO' : player.ready ? 'PRONTO' : 'A PREPARAR';
      row.append(dot,name,role); list.append(row);
    }
  };
  const renderRooms = rooms => {
    const list = el('room-list'); list.replaceChildren();
    if (!rooms.length) {
      const p = document.createElement('p'); p.className='muted';
      p.textContent='Nenhuma sala pública disponível. Cria uma ou entra por código.';
      list.append(p); return;
    }
    for (const item of rooms) {
      const row=document.createElement('div'); row.className='room-card';
      const info=document.createElement('div');
      const name=document.createElement('strong'); name.textContent=item.name;
      const details=document.createElement('small'); details.textContent=`${item.players}/${item.maxPlayers} OPERADORES · À ESPERA`;
      info.append(name,details);
      const button=document.createElement('button'); button.className='secondary-button'; button.textContent='ENTRAR';
      button.addEventListener('click',()=>send('join-room',{code:item.code,name:cleanName(),avatar:getAvatar()}));
      row.append(info,button); list.append(row);
    }
  };
  const showError = message => {
    const target = el('waiting-screen').classList.contains('visible') ? el('waiting-status') : el('lobby-status');
    if (target) target.textContent = message || 'Erro inesperado.';
  };
  const leaveLocal = () => {
    room=null;host=false;clearRemotes();onMonsterState(null);showScreen('lobby-screen');
  };

  function handle(packet) {
    switch (packet.type) {
      case 'welcome':
        playerId = packet.playerId;
        send('list-rooms');
        break;
      case 'public-rooms':
        renderRooms(packet.rooms || []);
        break;
      case 'room-joined':
        playerId = packet.playerId || playerId;
        room = packet.room;
        host = Boolean(packet.isHost);
        onMonsterState(room.monsterState || null);
        showScreen('waiting-screen');
        syncRoomPlayers(room.players);
        updateRoomUI();
        break;
      case 'room-state':
        room = packet.room;
        host = Boolean(room && room.ownerId === playerId);
        syncRoomPlayers(room?.players || []);
        updateRoomUI();
        if (room?.status === 'playing') onStart();
        break;
      case 'player-state':
        if (packet.playerId !== playerId) setRemote(packet.playerId, packet.state || {}, packet);
        break;
      case 'player-left':
        removeRemote(packet.playerId);
        break;
      case 'monster-state':
        onMonsterState(packet.state || null);
        break;
      case 'match-started':
        if (room) room.status = 'playing';
        onStart();
        break;
      case 'game-event':
        onGameEvent(packet.event, packet.data || {});
        break;
      case 'left-room':
        leaveLocal();
        send('list-rooms');
        break;
      case 'error':
        showError(packet.message);
        break;
    }
  }

  function connect() {
    closedByUser = false;
    try {
      socket = new WebSocket(url);
      socket.addEventListener('open', () => {
        reconnectDelay = 1800;
        status('SERVIDOR ONLINE · COOPERATIVO DISPONÍVEL', true);
        send('list-rooms');
      });
      socket.addEventListener('message', event => {
        try { handle(JSON.parse(event.data)); } catch (error) { console.warn('Mensagem multiplayer inválida', error); }
      });
      socket.addEventListener('close', () => {
        status('SEM LIGAÇÃO AO SERVIDOR · A TENTAR NOVAMENTE');
        if (room) el('waiting-status').textContent='Ligação interrompida. A tentar reconectar...';
        if (!closedByUser) {
          setTimeout(connect, reconnectDelay);
          reconnectDelay = Math.min(reconnectDelay*1.6,12000);
        }
      });
      socket.addEventListener('error', () => status('SERVIDOR INDISPONÍVEL · A TENTAR NOVAMENTE'));
    } catch (error) {
      status('NÃO FOI POSSÍVEL ABRIR A LIGAÇÃO MULTIPLAYER');
    }
  }

  function renderAvatar() {
    const avatar = cleanAvatar(getAvatar());
    const preview = el('avatar-preview');
    preview.className = `avatar-preview suit-${avatar.suit}`;
    preview.style.setProperty('--avatar-color', avatar.color);
    document.querySelectorAll('.swatch').forEach(button => button.classList.toggle('selected', button.dataset.color === avatar.color));
    document.querySelectorAll('.suit-choice').forEach(button => button.classList.toggle('selected', button.dataset.suit === avatar.suit));
  }

  function loadSettings() {
    const value = sanitizeSettings(readStored('ss-settings',{}));
    el('audio-volume').value=value.volume; el('audio-value').textContent=value.volume+'%';
    el('look-sensitivity').value=value.sensitivity; el('sensitivity-value').textContent=value.sensitivity+'%';
    el('graphics-quality').value=value.quality; el('reduce-motion').checked=value.reduceMotion;
    return value;
  }

  function bindUI() {
    el('menu-play').addEventListener('click',()=>showScreen('lobby-screen'));
    el('menu-avatar').addEventListener('click',()=>{renderAvatar();showScreen('avatar-screen');});
    el('menu-settings').addEventListener('click',()=>{settingsReturnScreen='menu-screen';loadSettings();showScreen('settings-screen');});
    el('lobby-back').addEventListener('click',()=>showScreen('menu-screen'));
    el('refresh-rooms').addEventListener('click',()=>send('list-rooms'));
    el('create-room-button').addEventListener('click',()=>send('create-room',{
      name:el('room-name').value.trim()||'Turno de Contenção', playerName:cleanName(),
      isPrivate:el('room-private').checked, avatar:getAvatar()
    }));
    el('join-code-button').addEventListener('click',()=>send('join-room',{
      code:el('room-code-input').value.trim().toUpperCase(),name:cleanName(),avatar:getAvatar()
    }));
    el('room-code-input').addEventListener('input',event=>{
      event.target.value=event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6);
    });
    el('leave-room-button').addEventListener('click',()=>send('leave-room'));
    el('ready-button').addEventListener('click',()=>{
      const ready=Boolean(room?.players?.find(player=>player.id===playerId)?.ready);
      send('set-ready',{ready:!ready});
    });
    el('start-match-button').addEventListener('click',()=>send('start-match'));
    el('copy-room-code').addEventListener('click',async()=>{
      try { await navigator.clipboard.writeText(room?.code||''); el('copy-room-code').textContent='COPIADO'; }
      catch { el('copy-room-code').textContent=room?.code||'SEM CÓDIGO'; }
    });
    el('avatar-back').addEventListener('click',()=>showScreen('menu-screen'));
    document.querySelectorAll('.swatch').forEach(button=>button.addEventListener('click',()=>{
      const avatar=cleanAvatar(getAvatar());avatar.color=button.dataset.color;setAvatar(avatar);renderAvatar();
    }));
    document.querySelectorAll('.suit-choice').forEach(button=>button.addEventListener('click',()=>{
      const avatar=cleanAvatar(getAvatar());avatar.suit=button.dataset.suit;setAvatar(avatar);renderAvatar();
    }));
    el('save-avatar').addEventListener('click',()=>{
      const avatar=cleanAvatar(getAvatar());setAvatar(avatar);writeStored('ss-avatar',avatar);showScreen('menu-screen');
    });
    el('settings-back').addEventListener('click',()=>showScreen(settingsReturnScreen));
    el('pause-settings').addEventListener('click',()=>{settingsReturnScreen='pause-screen';loadSettings();showScreen('settings-screen');});
    el('pause-leave').addEventListener('click',()=>{send('leave-room');location.reload();});
    el('audio-volume').addEventListener('input',event=>el('audio-value').textContent=event.target.value+'%');
    el('look-sensitivity').addEventListener('input',event=>el('sensitivity-value').textContent=event.target.value+'%');
    el('save-settings').addEventListener('click',()=>{
      const value=sanitizeSettings({
        volume:Number(el('audio-volume').value),
        sensitivity:Number(el('look-sensitivity').value),
        quality:el('graphics-quality').value,
        reduceMotion:el('reduce-motion').checked
      });
      writeStored('ss-settings',value);onSettings(value);showScreen(settingsReturnScreen);
    });
  }

  bindUI();
  const initialSettings=loadSettings();
  onSettings(initialSettings);
  connect();

  return {
    get playerId(){return playerId;},
    get room(){return room;},
    get inRoom(){return Boolean(room);},
    get isHost(){return host;},
    getRemoteTargets(){return [...remotes.entries()].map(([id,remote])=>({id,x:remote.target.x,z:remote.target.z,hidden:remote.hidden}));},
    sendPlayerState(state){send('player-state',{state:normalizePlayerStatePayload(state)});},
    sendMonsterState(state){send('monster-state',{state});},
    sendGameEvent(event,data={}){send('game-event',{event,data});},
    leave(){send('leave-room');},
    update(dt){
      for(const remote of remotes.values()){
        remote.group.position.x=THREE.MathUtils.damp(remote.group.position.x,remote.target.x,9,dt);
        remote.group.position.z=THREE.MathUtils.damp(remote.group.position.z,remote.target.z,9,dt);
        remote.group.position.y=THREE.MathUtils.damp(remote.group.position.y,remote.crouched?0.68:0,9,dt);
        remote.group.rotation.y=THREE.MathUtils.damp(remote.group.rotation.y,remote.yaw,9,dt);
        remote.group.scale.y=remote.crouched?0.76:1;
        const distance=Math.hypot(remote.target.x-remote.group.position.x,remote.target.z-remote.group.position.z);
        const legs=remote.group.userData.legs||[];
        if(distance>0.035){remote.animationClock+=dt*(remote.sprinting?13:9);const swing=Math.sin(remote.animationClock)*0.48;if(legs[0])legs[0].rotation.x=swing;if(legs[1])legs[1].rotation.x=-swing;}
        else {for(const leg of legs)leg.rotation.x=THREE.MathUtils.damp(leg.rotation.x,0,10,dt);}
        remote.group.visible=!remote.hidden;
      }
    }
  };
}
