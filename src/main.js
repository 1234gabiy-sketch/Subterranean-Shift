import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { setupMultiplayerUI } from './multiplayer.js';
import { createCampaign, beginCampaignMissions, completeCampaignMission, containCampaignMonster, finishCampaignExtraction } from './campaign.js';
import { getMovementIntent, getMovementSpeed, approachVelocity, updateStamina } from './player-controller.js';
import { getGraphicsProfile } from './game-settings.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const ui = {
  root: $('game-root'), menu: $('menu-screen'), pause: $('pause-screen'), death: $('death-screen'),
  ending: $('ending-screen'), loading: $('loading'), objective: $('objective'), threat: $('threat'),
  stamina: $('stamina-fill'), heat: $('heat-fill'), emitter: $('emitter-status'), message: $('message'),
  prompt: $('prompt'), subtitles: $('subtitles'), sonar: $('sonar'), danger: $('danger'), fade: $('fade'),
  sector: $('sector')
};

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x11191a);
scene.fog = new THREE.FogExp2(0x172221, 0.014);
const camera = new THREE.PerspectiveCamera(76, innerWidth / innerHeight, 0.08, 120);
camera.rotation.order = 'YXZ';
scene.add(camera); // Necessário para renderizar lanterna e equipamento presos à câmara.
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.65));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
ui.root.prepend(renderer.domElement);

const physics = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
physics.broadphase = new CANNON.SAPBroadphase(physics);
physics.solver.iterations = 10;
physics.allowSleep = true;
const clock = new THREE.Clock();
const keys = new Set();
const worldMeshes = [];
const staticBodies = [];
function createSurfaceTextures(baseHex, seed, repeatX = 3, repeatY = 3) {
  const size = 128;
  const colorCanvas = document.createElement('canvas'), heightCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = heightCanvas.width = heightCanvas.height = size;
  const colorContext = colorCanvas.getContext('2d'), heightContext = heightCanvas.getContext('2d');
  const colorData = colorContext.createImageData(size, size), heightData = heightContext.createImageData(size, size);
  const base = new THREE.Color(baseHex);
  const toSrgb = value => value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const grain = Math.sin((x + seed) * 0.19) * Math.cos((y - seed) * 0.16);
    const fleck = Math.sin((x * 0.73 + y * 1.17 + seed) * 1.9) * 0.5;
    const variation = 0.76 + Math.min(1, Math.max(-1, grain * 0.12 + fleck * 0.08)) * 0.28;
    const h = Math.round(112 + (grain * 0.5 + fleck * 0.5) * 58 + 28 * Math.sin((x + y) * 0.065 + seed));
    colorData.data[i] = Math.round(255 * toSrgb(Math.min(1, base.r * variation)));
    colorData.data[i + 1] = Math.round(255 * toSrgb(Math.min(1, base.g * variation)));
    colorData.data[i + 2] = Math.round(255 * toSrgb(Math.min(1, base.b * variation)));
    colorData.data[i + 3] = 255;
    heightData.data[i] = heightData.data[i + 1] = heightData.data[i + 2] = h;
    heightData.data[i + 3] = 255;
  }
  colorContext.putImageData(colorData, 0, 0);
  heightContext.putImageData(heightData, 0, 0);
  const map = new THREE.CanvasTexture(colorCanvas), bumpMap = new THREE.CanvasTexture(heightCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const texture of [map, bumpMap]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  return { map, bumpMap };
}
const rockTextures = createSurfaceTextures('#7d8983', 17, 3, 5);
const concreteTextures = createSurfaceTextures('#626f70', 43, 2, 3);
const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: rockTextures.map, bumpMap: rockTextures.bumpMap, bumpScale: 0.055, roughness: 0.96 });
const concreteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: concreteTextures.map, bumpMap: concreteTextures.bumpMap, bumpScale: 0.035, roughness: 0.91 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x263031, roughness: 0.98 });
const rustMat = new THREE.MeshStandardMaterial({ color: 0x64402e, metalness: 0.6, roughness: 0.86 });
const metalMat = new THREE.MeshStandardMaterial({ color: 0x394244, metalness: 0.86, roughness: 0.55 });
const wetMat = new THREE.MeshStandardMaterial({ color: 0x17343a, metalness: 0.55, roughness: 0.25 });
const redMat = new THREE.MeshStandardMaterial({ color: 0x55100b, emissive: 0xb51b0d, emissiveIntensity: 1.5 });
const cyanMat = new THREE.MeshStandardMaterial({ color: 0x34787e, emissive: 0x145e65, emissiveIntensity: 1.0 });
const wireMat = new THREE.MeshBasicMaterial({ color: 0x8be7e5, wireframe: true, transparent: true, opacity: 0.8 });
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

let started = false, paused = false, gameOver = false, ending = false, hidden = false, crouched = false;
let yaw = 0, pitch = 0, elapsed = 0, introCinematic = false, cinematicClock = 0, cinematicStartX = 0, cinematicStartZ = 11.8, stamina = 100, heat = 0, lockout = 0;
let campaign = createCampaign();
let sonarUntil = 0, revealUntil = 0, stunUntil = 0, heldAt = 0, emitterHeld = false, messageUntil = 0, subtitleUntil = 0;
const revealObjects = [];
let flashlightOn = true, crusherUsed = false, crusherAnim = 0, liftAnim = 0, endingClock = 0;
let audioVolume = 0.7, lookSensitivity = 1, reduceCameraMotion = true;
let avatarConfig = (()=>{try{return JSON.parse(localStorage.getItem('ss-avatar'))||{color:'#69776b',suit:'utility'};}catch{return {color:'#69776b',suit:'utility'};}})();
let multiplayer = null, remoteMonsterSnapshot = null, playerNetClock = 0, monsterNetClock = 0;
const touchInput = {x:0,y:0,sprint:false};
const isTouchDevice = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
let lastSound = new THREE.Vector3(0, 0, -5), monsterState = 'patrol', monsterAlert = 0, monsterStun = 0;
const eliminatedPlayers = new Set();
let footstepClock = 0, growlClock = 4, noiseClock = 0;
const patrol = [new THREE.Vector3(0, 0, -5), new THREE.Vector3(3, 0, -9), new THREE.Vector3(-3, 0, -11), new THREE.Vector3(0, 0, -18)];
let patrolIndex = 0;
let audio = null;

function addBox(x, y, z, sx, sy, sz, material, collide = true, parent = scene) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
  if (parent === scene) worldMeshes.push(mesh);
  if (collide) {
    const body = new CANNON.Body({ mass: 0, material: new CANNON.Material('stone') });
    body.position.set(x, y, z);
    body.addShape(new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)));
    physics.addBody(body); staticBodies.push(body);
  }
  return mesh;
}
function addCylinder(x, y, z, radius, height, material, parent = scene, collide = false) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 9), material);
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
  if (collide && parent === scene) {
    const body = new CANNON.Body({ mass: 0 });
    body.position.set(x, y, z);
    body.addShape(new CANNON.Cylinder(radius, radius, height, 9));
    physics.addBody(body);
  }
  return mesh;
}
function addLight(color, intensity, distance, x, y, z, parent = scene) {
  const light = new THREE.PointLight(color, intensity, distance, 2);
  light.position.set(x, y, z); light.castShadow = false; parent.add(light); return light;
}
function makeSign(text, x, y, z, color = '#b7c8c0') {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#11191b'; ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#64716c'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, 504, 120);
  ctx.fillStyle = color; ctx.font = 'bold 34px monospace'; ctx.textAlign = 'center'; ctx.fillText(text, 256, 78);
  const texture = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }));
  mesh.position.set(x, y, z); scene.add(mesh);
}

function buildEnvironment() {
  const floor = new THREE.MeshStandardMaterial({ map: (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#66716f'; g.fillRect(0,0,128,128);
    for (let i=0;i<1000;i++) { const a=20+Math.random()*65; g.fillStyle='rgba('+a+','+(a+5)+','+(a+3)+','+(Math.random()*0.16)+')'; g.fillRect(Math.random()*128,Math.random()*128,2+Math.random()*4,2+Math.random()*4); }
    const t = new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(2,5); return t;
  })(), color: 0xe0e5df, roughness: 0.99 });
  addBox(0, -0.25, -10, 10, 0.5, 48, floor);
  // Terminate corridor walls before the control room to leave a wide playable connection.
  addBox(-5.1, 2.8, -5.25, 0.5, 5.6, 38.5, rockMat);
  addBox(5.1, 2.8, -5.25, 0.5, 5.6, 38.5, rockMat);
  addBox(0, 5.6, -10, 10, 0.5, 48, darkMat);
  addBox(0, 2.8, 14.2, 10, 5.6, 0.7, rockMat);
  addBox(-7.4, 2.8, -34.5, 4.2, 5.6, 0.7, concreteMat);
  addBox(7.4, 2.8, -34.5, 4.2, 5.6, 0.7, concreteMat);
  addBox(0, 5.0, -34.5, 10.6, 1.2, 0.7, concreteMat);
  addBox(-9.5, 2.8, -30, 0.5, 5.6, 9, concreteMat);
  addBox(9.5, 2.8, -30, 0.5, 5.6, 9, concreteMat);
  // Cell block: rusted bars and locked cell doors.
  for (const z of [-2.5, -6.5, -10.5]) {
    for (let x = -4.25; x <= 4.25; x += 0.5) addCylinder(x, 1.55, z, 0.045, 3.1, rustMat);
    addBox(0, 3.15, z, 9, 0.12, 0.18, metalMat, false);
  }
  for (const z of [-1, -5, -9]) {
    addBox(-3.9, 1.6, z, 1.8, 3.2, 0.25, darkMat, false);
    addBox(3.9, 1.6, z, 1.8, 3.2, 0.25, darkMat, false);
    addLight(0xffb36b, 0.8, 7, -4.5, 4.7, z);
  }
  makeSign('BLOCO DE CELAS // -04', 0, 4.4, -1.5, '#d7b78a');
  // Hiding duct near cell junction.
  addBox(-3.4, 0.85, -4.8, 1.4, 1.5, 1.1, metalMat);
  addBox(-3.4, 1.7, -4.8, 1.8, 0.2, 1.4, rustMat, false);
  // Flooded tunnels and rippling water surface.
  const water = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 11), new THREE.MeshPhysicalMaterial({
    color: 0x17424a, transparent: true, opacity: 0.62, roughness: 0.18, metalness: 0.25,
    transmission: 0.08, clearcoat: 0.8
  }));
  water.rotation.x = -Math.PI / 2; water.position.set(0, 0.42, -18); scene.add(water);
  const waterLine = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 10.8), new THREE.MeshBasicMaterial({ color: 0x2d6870, transparent: true, opacity: 0.16, wireframe: true }));
  waterLine.rotation.x = -Math.PI / 2; waterLine.position.set(0, 0.44, -18); scene.add(waterLine);
  addLight(0x1e6670, 1.4, 13, 0, 3.8, -18);
  const puddleMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x42686b, metalness: 0.58, roughness: 0.13, clearcoat: 1,
    transparent: true, opacity: 0.58, depthWrite: false
  });
  for (const [x,z,r] of [[-2.8,-15.6,1.1],[2.5,-18.3,1.4],[-1.3,-21.0,0.8],[3.1,-28.2,0.9]]) {
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(r, 28), puddleMaterial);
    puddle.rotation.x = -Math.PI / 2; puddle.position.set(x, 0.012, z);
    puddle.scale.y = 0.58; scene.add(puddle);
  }
  makeSign('TUNEIS ALAGADOS // PRESSAO INSTAVEL', 0, 4.25, -13.1, '#79c2c1');
  // Ceiling stalactites.
  for (let i=0;i<32;i++) {
    const x = (Math.random()-0.5)*9, z = 12-Math.random()*40, h = 0.6+Math.random()*2.2;
    const rock = new THREE.Mesh(new THREE.ConeGeometry(0.25+Math.random()*0.3, h, 6), rockMat);
    rock.position.set(x, 5.15-h/2, z); rock.rotation.z = (Math.random()-0.5)*0.16; rock.castShadow = true; scene.add(rock);
  }
  // Control room and hydraulic crusher.
  addBox(0, 0.18, -30, 17.5, 0.35, 9, concreteMat);
  addBox(-8.8, 2.8, -30, 0.5, 5.6, 9, concreteMat);
  addBox(8.8, 2.8, -30, 0.5, 5.6, 9, concreteMat);
  addBox(0, 5.45, -30, 17.5, 0.3, 9, darkMat, false);
  makeSign('SALA DE CONTROLO // PRENSA H-09', 0, 4.4, -26.15, '#e1c49c');
  for (const x of [-3.6, 3.6]) {
    addBox(x, 2.4, -30, 0.5, 4.8, 0.6, rustMat);
    addLight(0xffa45d, 0.9, 7, x, 4.8, -30);
  }
  const crusher = new THREE.Group(); scene.add(crusher);
  addBox(0, 4.8, -30, 4.2, 0.55, 3.5, metalMat, false, crusher);
  for (const x of [-1.6, 1.6]) addCylinder(x, 3.4, -30, 0.16, 2.4, rustMat, crusher);
  crusher.userData.homeY = 4.8;
  // Lever and lift.
  addBox(-6.0, 0.8, -30.4, 0.5, 1.6, 0.5, metalMat);
  const lever = addBox(-6.0, 1.65, -30.4, 0.14, 1.4, 0.14, redMat, false);
  lever.rotation.z = -0.35;
  const lift = new THREE.Group(); scene.add(lift);
  addBox(5.3, 0.3, -35.6, 3.2, 0.45, 3.0, metalMat, false, lift);
  for (const x of [3.7, 6.9]) for (const z of [-37.1, -34.1]) addBox(x, 2.5, z, 0.18, 5, 0.18, rustMat, false, lift);
  addBox(5.3, 4.8, -35.6, 3.4, 0.2, 3.2, darkMat, false, lift);
  addBox(6.95, 1.6, -35.4, 0.1, 2.2, 0.12, redMat, false, lift);
  makeSign('ELEVADOR DE CARGA // SUBIDA', 5.2, 3.7, -33.9, '#e9c78e');
  addLight(0xff3a20, 1.1, 8, 6.6, 3.8, -35.4);
  // Industrial pipes and debris.
  for (let i=0;i<14;i++) {
    const z = 10-i*3.1, x = i%2 ? -4.55 : 4.55;
    addCylinder(x, 4.95, z, 0.13, 2.5, wetMat).rotation.z = Math.PI/2;
  }
  for (let i=0;i<18;i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3+Math.random()*0.45, 0), rockMat);
    rock.position.set((Math.random()-0.5)*8, 0.15, 13+Math.random()*2.5);
    rock.rotation.set(Math.random(),Math.random(),Math.random()); scene.add(rock);
  }
  return { water, waterLine, crusher, lift, lever };
}

function createDevice() {
  const device = new THREE.Group();
  addBox(0, 0, 0, 0.26, 0.34, 0.15, metalMat, false, device);
  addBox(0, 0.07, 0.085, 0.16, 0.1, 0.02, cyanMat, false, device);
  addCylinder(-0.07, 0.24, -0.02, 0.018, 0.22, rustMat, device);
  addCylinder(0.07, 0.24, -0.02, 0.018, 0.22, rustMat, device);
  const emitterLight = addLight(0x63d9df, 0.6, 1.8, 0, 0.05, 0.2, device);
  device.position.set(0.36, -0.28, -0.58);
  camera.add(device);
  return { device, emitterLight };
}
function createFlashlight() {
  const spot = new THREE.SpotLight(0xe4f0e9, 12, 28, Math.PI/6, 0.42, 1.25);
  camera.add(spot); spot.position.set(0.1, -0.05, 0.05); spot.target.position.set(0,0,-1); camera.add(spot.target);
  return spot;
}
function createDustField() {
  const count = 260, positions = new Float32Array(count * 3);
  for (let i=0;i<count;i++) {
    positions[i*3]=(Math.random()-0.5)*8.6;
    positions[i*3+1]=0.25+Math.random()*4.5;
    positions[i*3+2]=12-Math.random()*46;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const material=new THREE.PointsMaterial({color:0xb9d1c9,size:0.028,transparent:true,opacity:0.28,depthWrite:false,sizeAttenuation:true});
  const points=new THREE.Points(geometry,material);
  points.frustumCulled=false;scene.add(points);return points;
}
function createMonster() {
  const g = new THREE.Group();
  const procedural = new THREE.Group();
  const feather = new THREE.MeshStandardMaterial({ color: 0x292c2b, roughness: 0.96 });
  const redFeather = new THREE.MeshStandardMaterial({ color: 0x512b25, roughness: 0.98 });
  const bone = new THREE.MeshStandardMaterial({ color: 0x777b70, roughness: 0.88 });
  const claw = new THREE.MeshStandardMaterial({ color: 0x171b1b, metalness: 0.18, roughness: 0.42 });
  function part(geo, mat, p, s = [1,1,1], parent = procedural) {
    const m = new THREE.Mesh(geo,mat); m.position.set(...p); m.scale.set(...s); m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
  }
  part(new THREE.CapsuleGeometry(0.52,1.15,5,9), feather, [0,1.38,0], [1,1.05,0.82]);
  part(new THREE.SphereGeometry(0.42,10,8), redFeather, [0,2.25,-0.1], [1,1,0.9]);
  part(new THREE.ConeGeometry(0.3,1.0,8), redFeather, [0,2.05,0.65], [1,1,1]).rotation.x = Math.PI/2;
  part(new THREE.SphereGeometry(0.3,9,7), bone, [0,2.5,-0.48], [0.85,0.8,1.1]);
  part(new THREE.ConeGeometry(0.27,0.95,8), bone, [0,2.43,-0.95], [1,0.75,1.15]).rotation.x = -Math.PI/2;
  for(let i=0;i<7;i++) part(new THREE.ConeGeometry(0.045,0.22,5), claw, [-0.22+i*0.073,2.24,-1.23], [1,1,1]);
  for(const side of [-1,1]) {
    const arm = part(new THREE.CapsuleGeometry(0.16,0.7,4,7), redFeather, [side*0.67,1.7,-0.15], [1,1.15,1]);
    arm.rotation.z = side*0.55;
    part(new THREE.ConeGeometry(0.14,1.0,5), claw, [side*0.88,1.24,-0.68], [1,1,1]).rotation.x = -0.6;
    part(new THREE.CapsuleGeometry(0.18,0.62,4,7), feather, [side*0.29,0.55,0.08]);
    part(new THREE.ConeGeometry(0.15,0.48,5), claw, [side*0.3,0.16,-0.22]);
  }
  const sail = part(new THREE.ConeGeometry(0.82,2.25,8), redFeather, [0,2.8,0.48], [0.5,1,0.35]);
  sail.rotation.x = Math.PI/2; sail.rotation.z = Math.PI;
  const tail = part(new THREE.CapsuleGeometry(0.22,1.45,4,7), feather, [0,1.1,0.92], [0.8,0.8,1.5]);
  tail.rotation.x = 1.1;
  g.add(procedural);
  g.position.set(0,0,-7); scene.add(g);
  return { group:g, procedural, sail, tail, loadedModel:null };
}

const map = buildEnvironment();
const dustField = createDustField();
const device = createDevice();
const flashlight = createFlashlight();
const monster = createMonster();
const monsterPos = monster.group.position;
monster.group.visible = false;
const player = new CANNON.Body({ mass: 72, position: new CANNON.Vec3(0,0.62,11.8), fixedRotation: true, linearDamping: 0.025, angularDamping: 1 });
player.addShape(new CANNON.Sphere(0.36));
physics.addBody(player);
const ambient = new THREE.HemisphereLight(0x9bb7b5, 0x343b34, 1.35); scene.add(ambient);
const fillLight = new THREE.DirectionalLight(0xc3d4c8, 1.55); fillLight.position.set(-10, 18, 8); fillLight.castShadow = true;
fillLight.shadow.mapSize.set(1024, 1024);
fillLight.shadow.camera.near = 0.5; fillLight.shadow.camera.far = 75;
fillLight.shadow.camera.left = -15; fillLight.shadow.camera.right = 15;
fillLight.shadow.camera.top = 15; fillLight.shadow.camera.bottom = -18;
fillLight.shadow.bias = -0.00015; fillLight.shadow.normalBias = 0.025;
fillLight.shadow.camera.updateProjectionMatrix(); scene.add(fillLight);
const entranceLight = addLight(0x9ec5c8, 2.7, 23, 0, 4.6, 8);
addLight(0xffc58a, 1.8, 12, -4.3, 4.7, -3);
addLight(0x61b8c0, 2.0, 16, 4.3, 4.7, -17);
addLight(0xff765e, 2.2, 14, 0, 4.7, -30);


// Optional generated Tripo GLBs. Procedural geometry remains active when files are absent.
const gltfLoader = new GLTFLoader();
function fitModel(root, targetHeight) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = targetHeight / Math.max(size.y, 0.001);
  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  const fitted = new THREE.Box3().setFromObject(root);
  const center = fitted.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.y -= fitted.min.y;
  root.position.z -= center.z;
}
function loadGeneratedAssets() {
  gltfLoader.load('/models/splicer04.glb', (gltf) => {
    const model = gltf.scene;
    fitModel(model, 3.05);
    monster.group.add(model);
    monster.loadedModel = model;
    monster.procedural.visible = false;
  }, undefined, () => console.info('[Subterranean Shift] splicer04.glb ausente; fallback procedural ativo.'));
  gltfLoader.load('/models/emissor_sismico.glb', (gltf) => {
    const model = gltf.scene;
    fitModel(model, 0.42);
    device.device.add(model);
    for (const child of device.device.children) {
      if (child !== model && !child.isLight) child.visible = false;
    }
  }, undefined, () => console.info('[Subterranean Shift] emissor_sismico.glb ausente; fallback procedural ativo.'));
  gltfLoader.load('/models/props_prisao.glb', (gltf) => {
    const props = gltf.scene;
    fitModel(props, 4.2);
    props.position.set(-3.3, 0, -25.2);
    scene.add(props);
  }, undefined, () => console.info('[Subterranean Shift] props_prisao.glb ausente; cenário procedural ativo.'));
}
loadGeneratedAssets();

const MISSION_LOCATIONS = [
  { id: 'restore-power', x: -3.35, z: -12.6, label: 'RESTABELECE A ENERGIA' },
  { id: 'stabilize-pressure', x: 3.35, z: -22.6, label: 'ESTABILIZA A PRESSÃO' }
];
function createMissionConsole(mission, accent) {
  addBox(mission.x, 0.62, mission.z, 0.82, 1.22, 0.62, metalMat, true);
  addBox(mission.x, 1.1, mission.z + 0.34, 0.56, 0.48, 0.12, cyanMat, false);
  const indicator = addLight(accent, 2.4, 7, mission.x, 1.9, mission.z + 0.24);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.045, 7, 36),
    new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.82 }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(mission.x, 0.035, mission.z); scene.add(ring);
  makeSign(mission.label, mission.x, 2.25, mission.z + 0.43, '#d6e8df');
  return { ...mission, indicator, ring, completed: false };
}
function createLocalOperator() {
  const group = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color: avatarConfig.color || '#69776b', roughness: 0.86 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2524, metalness: 0.3, roughness: 0.72 });
  const helmet = new THREE.MeshStandardMaterial({ color: 0x303a38, metalness: 0.42, roughness: 0.38 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.72, 4, 8), suit);
  torso.name = 'operator-suit'; torso.position.y = 1.02; group.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.31, 14, 12), helmet);
  head.scale.set(1, 1.12, 0.98); head.position.y = 1.82; group.add(head);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.55, 0.22), dark);
  pack.position.set(0, 1.05, 0.34); group.add(pack);
  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.48, 3, 7), dark);
    leg.position.set(side * 0.16, 0.38, 0); group.add(leg); legs.push(leg);
  }
  group.traverse(object => { if (object.isMesh) object.castShadow = true; });
  group.visible = false; scene.add(group);
  return { group, legs, suit };
}
const missionConsoles = MISSION_LOCATIONS.map((mission, index) =>
  createMissionConsole(mission, index === 0 ? 0x76d9cb : 0xe9b16c)
);
const localOperator = createLocalOperator();

function initializeAudio() {
  if (audio) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audio = new AC();
}
function tone(freq, duration=0.25, type='sine', volume=0.09, position=null) {
  if (!audio) return;
  const osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq,audio.currentTime);
  gain.gain.setValueAtTime(0.0001,audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002,volume*audioVolume),audio.currentTime+0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001,audio.currentTime+duration);
  let tail = gain;
  if (position) {
    const p = audio.createPanner(); p.panningModel='HRTF'; p.distanceModel='inverse';
    p.positionX.value=position.x; p.positionY.value=position.y+1; p.positionZ.value=position.z;
    gain.connect(p); tail=p;
  }
  osc.connect(gain); tail.connect(audio.destination); osc.start(); osc.stop(audio.currentTime+duration+0.03);
}
function rumble(duration=0.8, volume=0.1, position=null) {
  tone(48,duration,'sawtooth',volume,position);
  tone(73,duration,'triangle',volume*0.45,position);
}
function showMessage(text,duration=2.8) {
  ui.message.textContent=text; ui.message.classList.add('visible'); messageUntil=elapsed+duration;
}
function subtitle(text,duration=3.8) {
  ui.subtitles.textContent=text; ui.subtitles.classList.add('visible'); subtitleUntil=elapsed+duration;
}
function objective(text) { ui.objective.textContent=text; }
function soundAt(position) { lastSound.copy(position); monsterAlert=7; if(monsterState!=='stunned') monsterState='investigate'; }

function pulse() {
  if(lockout>0 || !started || paused || gameOver || ending) return;
  heat=Math.min(100,heat+15);
  sonarUntil=elapsed+3;
  revealUntil=elapsed+3;
  revealGeometry();
  ui.sonar.classList.add('active');
  tone(420,0.4,'sine',0.15);
  tone(780,0.65,'triangle',0.09);
  soundAt(new THREE.Vector3(player.position.x,0,player.position.z));
  if(multiplayer?.inRoom && !multiplayer.isHost) multiplayer.sendGameEvent('sound-pulse');
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3,0.035,5,40), new THREE.MeshBasicMaterial({color:0x9fe5e5,transparent:true,opacity:0.9}));
  ring.rotation.x=Math.PI/2; ring.position.set(player.position.x,0.7,player.position.z); scene.add(ring);
  const start=elapsed;
  const tick=()=>{ const t=(elapsed-start)/1.1; ring.scale.setScalar(1+t*17); ring.material.opacity=Math.max(0,0.9-t); if(t<1.1) requestAnimationFrame(tick); else {scene.remove(ring);ring.geometry.dispose();ring.material.dispose();} };
  tick();
  showMessage('PULSO DE ECOLOCALIZAÇÃO // 3 SEGUNDOS',1.8);
}
function clearRevealGeometry() {
  for (const object of revealObjects) {
    scene.remove(object);
    object.geometry?.dispose?.();
    object.material?.dispose?.();
  }
  revealObjects.length = 0;
}
function revealGeometry() {
  clearRevealGeometry();
  for (const source of worldMeshes) {
    if (!source.geometry) continue;
    source.updateWorldMatrix(true, false);
    const line = new THREE.LineSegments(
      new THREE.EdgesGeometry(source.geometry, 22),
      new THREE.LineBasicMaterial({ color: 0x8be7e5, transparent: true, opacity: 0.72, depthTest: false })
    );
    line.position.setFromMatrixPosition(source.matrixWorld);
    line.quaternion.setFromRotationMatrix(source.matrixWorld);
    line.scale.setFromMatrixScale(source.matrixWorld);
    line.renderOrder = 20;
    scene.add(line);
    revealObjects.push(line);
  }
  const silhouette = new THREE.BoxHelper(monster.group, 0x8be7e5);
  silhouette.material.transparent = true;
  silhouette.material.opacity = 0.95;
  silhouette.material.depthTest = false;
  silhouette.renderOrder = 21;
  scene.add(silhouette);
  revealObjects.push(silhouette);
}
function stun() {
  if(lockout>0 || !started || paused || gameOver || ending) return;
  heat=Math.min(100,heat+27);
  if(multiplayer?.inRoom && !multiplayer.isHost) {
    multiplayer.sendGameEvent('stun-request');
    showMessage('PEDIDO DE ATORDOAMENTO ENVIADO',1.8);
    if(heat>=100) overheat();
    return;
  }
  const playerPos=new THREE.Vector3(player.position.x,0,player.position.z);
  const target=new THREE.Vector3(monsterPos.x,0,monsterPos.z);
  const dir=target.clone().sub(playerPos).normalize();
  const view=new THREE.Vector3(Math.sin(yaw),0,-Math.cos(yaw));
  if(playerPos.distanceTo(target)<7.2 && view.dot(dir)>0.42) {
    monsterStun=4; monsterState='stunned'; soundAt(target);
    rumble(0.7,0.18,target); showMessage('ATORDOAMENTO CONFIRMADO // FOGE!',2.4);
    subtitle('O som... dói...',2.4);
  } else {
    rumble(0.45,0.08); showMessage('SEM RESPOSTA // ALVO FORA DO CONE',1.8);
    soundAt(playerPos);
  }
}
function beginEmitter() {
  if(emitterHeld || lockout>0 || !started || paused || introCinematic) return;
  emitterHeld=true; heldAt=performance.now(); device.emitterLight.intensity=2.8;
}
function releaseEmitter() {
  if(!emitterHeld) return;
  const duration=performance.now()-heldAt; emitterHeld=false; device.emitterLight.intensity=0.6;
  if(duration>430) stun(); else pulse();
  if(heat>=100) overheat();
}
function overheat() {
  lockout=8; heat=100; tone(1650,1.2,'square',0.18); showMessage('SOBREAQUECIMENTO // EMISSOR BLOQUEADO',3);
  soundAt(new THREE.Vector3(player.position.x,0,player.position.z));
  if(multiplayer?.inRoom && !multiplayer.isHost) multiplayer.sendGameEvent('overheat-whistle');
  monsterState='chase'; monsterAlert=12;
}
function updateMissionVisuals() {
  missionConsoles.forEach((consoleItem, index) => {
    consoleItem.completed = campaign.completed.includes(consoleItem.id);
    const active = campaign.phase === 'missions' && campaign.missionIndex === index && !consoleItem.completed;
    consoleItem.indicator.intensity = consoleItem.completed ? 0.45 : active ? 3.2 : 1.05;
    consoleItem.ring.material.color.set(consoleItem.completed ? 0x78b987 : active ? 0xa2e7db : 0x748783);
    consoleItem.ring.material.opacity = consoleItem.completed ? 0.3 : active ? 0.95 : 0.38;
  });
}
function applyMissionCompletion(missionId) {
  const result = completeCampaignMission(campaign, missionId);
  if (!result.accepted) return false;
  campaign = result.campaign;
  updateMissionVisuals();
  if (result.releasedMonster) {
    monsterPos.set(0, 0, -28);
    monster.group.position.set(0, 0, -28);
    monster.group.visible = true;
    monsterState = 'investigate'; monsterAlert = 10; growlClock = 0.7;
    lastSound.set(0, 0, -28);
    rumble(2.7, 0.25, monsterPos);
    subtitle('Central... há qualquer coisa a sair da sala de controlo.', 5);
    showMessage('CONFINAMENTO FALHOU // SINAL BIOLÓGICO CONFIRMADO', 4);
    objective('MISSÃO DE CONTENÇÃO: atrai a criatura para debaixo da prensa H-09.');
  } else {
    objective('MISSÃO 2/2: estabiliza a pressão no túnel alagado.');
    showMessage('RELÉ ATIVO // AVANÇA PARA A VÁLVULA DE PRESSÃO', 3);
    tone(620, 0.32, 'sine', 0.1);
  }
  if (multiplayer?.inRoom && multiplayer.isHost) multiplayer.sendGameEvent('mission-progress', { missionId });
  return true;
}
function requestMissionCompletion(missionId) {
  if (multiplayer?.inRoom) multiplayer.sendGameEvent('mission-complete', { missionId });
  else applyMissionCompletion(missionId);
}
function triggerCrusher() {
  if (crusherUsed || campaign.phase !== 'monster') return false;
  const result = containCampaignMonster(campaign);
  if (!result.accepted) return false;
  campaign = result.campaign;
  crusherUsed = true; crusherAnim = 0; monsterStun = 99; monsterState = 'stunned';
  multiplayer?.sendGameEvent('crusher-trigger');
  rumble(2.5, 0.22); showMessage('PRENSA H-09 // DESCIDA AUTORIZADA', 3);
  objective('Entra no elevador de carga e aciona a subida.');
  return true;
}
function interact() {
  if(!started || introCinematic || gameOver || ending) return;
  const p=new THREE.Vector3(player.position.x,0,player.position.z);
  if (campaign.phase === 'missions') {
    const active = MISSION_LOCATIONS[campaign.missionIndex];
    const distance = active ? p.distanceTo(new THREE.Vector3(active.x,0,active.z)) : Infinity;
    if (active && distance < 3.0) { requestMissionCompletion(active.id); return; }
    const other = MISSION_LOCATIONS.find(mission => mission.id !== active?.id && p.distanceTo(new THREE.Vector3(mission.x,0,mission.z)) < 3.0);
    if (other) { showMessage('SEGUE A ORDEM DOS OBJETIVOS NO HUD.', 2.2); return; }
  }
  if(p.distanceTo(new THREE.Vector3(-3.4,0,-4.8))<2.1) {
    hidden=!hidden; crouched=hidden; showMessage(hidden?'ESCONDIDO NO DUTO':'SAÍSTE DO DUTO',2); tone(hidden?180:260,0.2,'triangle',0.08); return;
  }
  if(p.distanceTo(new THREE.Vector3(-6,0,-30.4))<2.6) {
    if (multiplayer?.inRoom && !multiplayer.isHost) { showMessage('SÓ O ANFITRIÃO PODE ATIVAR A PRENSA.', 2.4); return; }
    if (campaign.phase !== 'monster') { showMessage('A PRENSA SÓ PODE SER ARMADA DEPOIS DA FALHA DE CONFINAMENTO.', 2.7); return; }
    if(crusherUsed) {showMessage('PRENSA BLOQUEADA // CONTENÇÃO CONCLUÍDA',2);return;}
    const d=p.distanceTo(new THREE.Vector3(monsterPos.x,0,monsterPos.z));
    if(d>5.0 || monsterPos.z>-25) { showMessage('ATRai A CRIATURA PARA DEBAIXO DA PRENSA',2.6); return; }
    triggerCrusher(); return;
  }
  if(p.distanceTo(new THREE.Vector3(5.3,0,-35.6))<3.2) {
    if(!crusherUsed || campaign.phase !== 'escape') {showMessage('ELEVADOR BLOQUEADO // CONTENÇÃO INCOMPLETA',2.6);return;}
    campaign = finishCampaignExtraction(campaign);
    beginEnding(); return;
  }
  showMessage('NÃO HÁ NADA PARA INTERAGIR AQUI',1.5);
}
function beginEnding() {
  ending=true; liftAnim=0; endingClock=0; ui.fade.classList.add('on');
  subtitle('Finalmente... ar fresco.',3);
  tone(520,1.1,'sine',0.08); tone(660,1.3,'sine',0.07);
  objective('...');
  setTimeout(()=>{ui.fade.classList.remove('on');showMessage('ELEVADOR EM MOVIMENTO',2);},850);
}

function updateCinematic(dt) {
  cinematicClock = Math.min(6.2, cinematicClock + dt);
  const t = THREE.MathUtils.clamp(cinematicClock / 6.2, 0, 1);
  const eased = t * t * (3 - 2 * t);
  const x = cinematicStartX + Math.sin(t * Math.PI) * 0.38;
  const z = cinematicStartZ - eased * 7.1;
  player.position.set(x, 0.62, z);
  player.velocity.set(0, 0, 0);
  localOperator.group.position.set(x, 0, z);
  localOperator.group.rotation.y = Math.PI + Math.sin(t * Math.PI * 1.4) * 0.08;
  const stride = Math.sin(cinematicClock * 8.5) * (1 - t * 0.35);
  localOperator.legs[0].rotation.x = stride;
  localOperator.legs[1].rotation.x = -stride;
  camera.position.set(x, 2.36, z + 4.15);
  camera.lookAt(x, 1.35, z - 1.3);
  if (cinematicClock >= 6.2) {
    introCinematic = false;
    localOperator.group.visible = false;
    player.position.set(x, 0.62, z);
    camera.rotation.set(0, 0, 0, 'YXZ');
    campaign = beginCampaignMissions(campaign);
    updateMissionVisuals();
    objective('MISSÃO 1/2: restabelece a energia no relé do bloco de celas.');
    showMessage('EQUIPA NO LOCAL // COMEÇAM OS OBJETIVOS', 3.5);
    subtitle('Central, chegámos. Primeiro reativamos o relé, depois abrimos a purga.', 4.5);
  }
}
function updatePlayer(dt) {
  const water=player.position.z<-13 && player.position.z>-23.5;
  const move=getMovementIntent(keys,touchInput,yaw);
  const moving=move.magnitude>0.01;
  const sprint=(keys.has('ShiftLeft') || touchInput.sprint) && stamina>1 && !crouched && moving;
  const speed=getMovementSpeed({sprintRequested:sprint,stamina,crouched,inWater:water});
  if(moving) player.wakeUp();
  player.velocity.x=approachVelocity(player.velocity.x,move.x*speed,dt,24);
  player.velocity.z=approachVelocity(player.velocity.z,move.z*speed,dt,24);
  stamina=updateStamina(stamina,dt,sprint);
  if(player.position.y<0.25) {player.position.y=0.38;player.velocity.y=Math.max(0,player.velocity.y);}
  const cameraY=crouched?1.05:1.55;
  camera.position.set(player.position.x,player.position.y+cameraY,player.position.z);
  camera.rotation.set(pitch,yaw,0,'YXZ');
  if(moving) {
    footstepClock-=dt;
    if(footstepClock<=0) {tone(water?90:65,0.07,'triangle',sprint?0.04:0.028);footstepClock=sprint?0.23:0.34;}
  }
  flashlight.intensity=flashlightOn?12:0;
  ui.stamina.style.width=stamina+'%';
}
function updateMonster(dt) {
  if (!campaign.monsterReleased) {
    monster.group.visible = false;
    ui.threat.textContent = 'SINAL BIOLÓGICO: NÃO CONFIRMADO';
    return;
  }
  if(multiplayer?.inRoom && !multiplayer.isHost) {
    if(!remoteMonsterSnapshot) {
      monster.group.visible=false;
      ui.threat.textContent='A SINCRONIZAR SINAL DA EQUIPA...';
      return;
    }
    const target=remoteMonsterSnapshot;
    monster.group.position.lerp(new THREE.Vector3(target.x,target.y,target.z),Math.min(1,dt*9));
    monster.group.rotation.y=target.yaw||0;
    monsterState=target.state||'patrol';
    monster.group.visible=!target.dead;
    if(target.crusherUsed && !crusherUsed) {crusherUsed=true;crusherAnim=0;monsterState='stunned';}
    ui.threat.textContent=monsterState==='chase'?'AMEAÇA: APROXIMAÇÃO RÁPIDA':monsterState==='swim'?'SINAL SOB A ÁGUA':'SINAL BIOLÓGICO: INTERMITENTE';
    return;
  }
  const localTarget={id:multiplayer?.playerId||'local',x:player.position.x,z:player.position.z,hidden};
  const candidates=[localTarget,...(multiplayer?.getRemoteTargets?.()||[])].filter(target=>!target.hidden&&!eliminatedPlayers.has(target.id));
  const pos=new THREE.Vector3(monsterPos.x,0,monsterPos.z);
  const targetPlayer=candidates.sort((a,b)=>Math.hypot(a.x-pos.x,a.z-pos.z)-Math.hypot(b.x-pos.x,b.z-pos.z))[0]||null;
  const playerPos=targetPlayer?new THREE.Vector3(targetPlayer.x,0,targetPlayer.z):lastSound.clone();
  const d=playerPos.distanceTo(pos);
  const targetInWater=!!targetPlayer && targetPlayer.z<-13 && targetPlayer.z>-23.5;
  if(monsterStun>0) {monsterStun-=dt;monsterState='stunned';}
  else if(targetInWater) monsterState='swim';
  else if((targetPlayer && d<12.5) || monsterAlert>0) monsterState='chase';
  else monsterState='patrol';
  if(monsterAlert>0) monsterAlert-=dt;
  const swim=monsterState==='swim';
  monster.group.position.y=swim?-0.95:0;
  monster.sail.visible=true;
  monster.tail.visible=!swim;
  monster.procedural.visible=!monster.loadedModel || swim;
  if(monster.loadedModel) monster.loadedModel.visible=!swim;
  monster.tail.rotation.x=Math.sin(elapsed*3.2)*0.12+1.1;
  monster.group.visible=monsterState!=='dead';
  let target=patrol[patrolIndex];
  if(monsterState==='chase' || swim) target=playerPos;
  if(monsterState==='investigate') target=lastSound;
  if(monsterState==='patrol' && pos.distanceTo(target)<1.2) {patrolIndex=(patrolIndex+1)%patrol.length;target=patrol[patrolIndex];}
  if(monsterState!=='stunned' && monsterState!=='dead') {
    const dir=target.clone().sub(pos); dir.y=0;
    if(dir.lengthSq()>0.05) {
      dir.normalize();
      const speed=swim?4.8:(monsterState==='chase'?3.45:1.5);
      monsterPos.x+=dir.x*speed*dt; monsterPos.z+=dir.z*speed*dt;
      monster.group.rotation.y=Math.atan2(dir.x,dir.z);
    }
  }
  if(swim) {
    monster.group.position.y=-0.98+Math.sin(elapsed*2.7)*0.07;
    // Keep only the dorsal sail above the surface while swimming.
    monster.procedural.children.forEach((child)=>{ child.visible = child===monster.sail; });
  } else {
    monster.procedural.children.forEach((child)=>{child.visible=true;});
  }
  if(d<1.35 && targetPlayer && !crusherUsed && monsterState!=='stunned') {
    if(targetPlayer.id===multiplayer?.playerId || targetPlayer.id==='local') killPlayer();
    else if(multiplayer?.isHost && !eliminatedPlayers.has(targetPlayer.id)) {
      eliminatedPlayers.add(targetPlayer.id);
      multiplayer.sendGameEvent('player-killed',{targetId:targetPlayer.id});
    }
  }
  if(monsterState==='chase' && growlClock<=0) {tone(54,0.8,'sawtooth',0.11,pos);growlClock=4.5+Math.random()*2.5;}
  growlClock-=dt;
  ui.threat.textContent=monsterState==='chase'?'AMEAÇA: APROXIMAÇÃO RÁPIDA':monsterState==='swim'?'SINAL SOB A ÁGUA':'SINAL BIOLÓGICO: INTERMITENTE';
  if(multiplayer?.inRoom && multiplayer.isHost && elapsed-monsterNetClock>0.1) {
    monsterNetClock=elapsed;
    multiplayer.sendMonsterState({x:monsterPos.x,y:monster.group.position.y,z:monsterPos.z,yaw:monster.group.rotation.y,state:monsterState,dead:monsterState==='dead',crusherUsed});
  }
}
function updateCrusher(dt) {
  if(!crusherUsed) return;
  crusherAnim=Math.min(1,crusherAnim+dt*0.72);
  map.crusher.position.y=map.crusher.userData.homeY-3.8*(crusherAnim<0.8?crusherAnim/0.8:1);
  if(crusherAnim>=1) {monsterState='dead';monster.group.visible=false;monsterStun=999;objective('Entra no elevador de carga.');}
}
function updateLift(dt) {
  if(!ending) return;
  endingClock+=dt; liftAnim=Math.min(1,liftAnim+dt*0.16);
  map.lift.position.x=5.3-7.5*liftAnim;
  if(endingClock>3.1) {
    renderer.setClearColor(0x180404); scene.fog.color.setHex(0x180404);
    ui.ending.classList.add('visible');
    if(endingClock>7.5) {ui.ending.classList.add('blackout');subtitle('CLANG... CLANG... RRRRAAAH...',4);}
  }
}
function updateHUD(dt) {
  heat=Math.max(0,heat-dt*(lockout>0?0:5.5));
  playerNetClock-=dt;
  if(multiplayer?.inRoom && started && playerNetClock<=0) {
    playerNetClock=0.09;
    multiplayer.sendPlayerState({x:player.position.x,y:player.position.y,z:player.position.z,yaw,crouched,hidden,sprinting:keys.has('ShiftLeft')||touchInput.sprint,avatar:avatarConfig});
  }
  if(lockout>0) {lockout=Math.max(0,lockout-dt);ui.emitter.textContent='BLOQUEADO: '+lockout.toFixed(1)+'s';}
  else ui.emitter.textContent=heat>70?'EMISSOR: SOBREAQUECIDO':'EMISSOR: ESTÁVEL';
  ui.heat.style.width=heat+'%';
  if(elapsed>messageUntil) ui.message.classList.remove('visible');
  if(elapsed>subtitleUntil) ui.subtitles.classList.remove('visible');
  if(elapsed>sonarUntil) ui.sonar.classList.remove('active');
  if(elapsed>revealUntil && revealObjects.length) clearRevealGeometry();
  const p=new THREE.Vector3(player.position.x,0,player.position.z);
  let prompt='';
  const activeMission = campaign.phase === 'missions' ? MISSION_LOCATIONS[campaign.missionIndex] : null;
  if(activeMission && p.distanceTo(new THREE.Vector3(activeMission.x,0,activeMission.z))<3.0) prompt='E — '+activeMission.label;
  else if(p.distanceTo(new THREE.Vector3(-3.4,0,-4.8))<2.1) prompt='E — ENTRAR / SAIR DO DUTO';
  else if(p.distanceTo(new THREE.Vector3(-6,0,-30.4))<2.6 && campaign.phase === 'monster') prompt='E — ATIVAR PRENSA H-09';
  else if(p.distanceTo(new THREE.Vector3(5.3,0,-35.6))<3.2 && campaign.phase === 'escape') prompt='E — CHAMAR ELEVADOR';
  ui.prompt.textContent=prompt;
  const tip=$('controls-tip');
  if(tip) tip.textContent=isTouchDevice?'JOYSTICK: MOVER  ·  ARRASTAR: OLHAR  ·  USAR: INTERAGIR  ·  ECO: EMISSOR':'WASD: MOVER  ·  RATO: OLHAR  ·  E: INTERAGIR  ·  F: LANTERNA  ·  Q: EMISSOR';
  ui.sector.textContent=p.z>-1?'TÚNEL DE ACESSO // -04':p.z>-12?'BLOCO DE CELAS // -04':p.z>-24?'TÚNEIS ALAGADOS // -06':'SALA DE CONTROLO // -08';
}
function killPlayer() {
  if(gameOver || crusherUsed) return;
  gameOver=true; document.exitPointerLock?.(); ui.death.classList.add('visible'); rumble(0.8,0.16);
}
function resetGame() {
  location.reload();
}
function update(dt) {
  if(!started || paused || gameOver) { multiplayer?.update(dt); return; }
  elapsed+=dt;
  if(introCinematic) {
    updateCinematic(dt);
    updateHUD(dt);
    multiplayer?.update(dt);
    return;
  }
  if(!ending) {
    updatePlayer(dt);
    physics.step(1/60,Math.min(dt,0.05),4);
    // Keep the player grounded while retaining vertical collision response.
    updateMonster(dt);
    updateCrusher(dt);
    if(keys.has('KeyQ')) { /* hold handled by key edge events */ }
    if(lockout===0 && heat>=100) overheat();
  }
  updateLift(dt);
  updateHUD(dt);
  multiplayer?.update(dt);
  map.waterLine.material.opacity=0.12+Math.sin(elapsed*2)*0.06;
  dustField.rotation.y=Math.sin(elapsed*0.12)*0.025;
  dustField.position.y=Math.sin(elapsed*0.7)*0.055;
}

let touchStickPointer=null,touchLookPointer=null,lastTouchPoint=null;
function setupTouchControls() {
  const stick=$('touch-stick'),thumb=$('touch-stick-thumb');
  const move=e=>{
    const rect=stick.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2,r=rect.width*0.34;
    const dx=e.clientX-cx,dy=e.clientY-cy,len=Math.hypot(dx,dy),scale=len>r?r/len:1;
    touchInput.x=Math.max(-1,Math.min(1,dx*scale/r));
    touchInput.y=Math.max(-1,Math.min(1,dy*scale/r));
    thumb.style.transform=`translate(${touchInput.x*34}px,${touchInput.y*34}px)`;
  };
  stick.addEventListener('pointerdown',e=>{touchStickPointer=e.pointerId;stick.setPointerCapture(e.pointerId);move(e);});
  stick.addEventListener('pointermove',e=>{if(e.pointerId===touchStickPointer)move(e);});
  const stop=e=>{if(e.pointerId===touchStickPointer){touchStickPointer=null;touchInput.x=0;touchInput.y=0;thumb.style.transform='translate(0,0)';}};
  stick.addEventListener('pointerup',stop);stick.addEventListener('pointercancel',stop);
  const hold=(id,down,up)=>{const button=$(id);button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);down();});['pointerup','pointercancel','lostpointercapture'].forEach(name=>button.addEventListener(name,up));};
  hold('touch-sprint',()=>{touchInput.sprint=true;$('touch-sprint').classList.add('active');},()=>{touchInput.sprint=false;$('touch-sprint').classList.remove('active');});
  $('touch-crouch').addEventListener('click',()=>{crouched=!crouched;$('touch-crouch').classList.toggle('active',crouched);});
  $('touch-interact').addEventListener('click',interact);
  $('touch-flashlight').addEventListener('click',()=>{flashlightOn=!flashlightOn;flashlight.intensity=flashlightOn?12:0;$('touch-flashlight').classList.toggle('active',flashlightOn);});
  hold('touch-emitter',beginEmitter,releaseEmitter);
  $('touch-pause').addEventListener('click',()=>{paused=true;ui.pause.classList.add('visible');});
}

function animate() {
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),0.05);
  update(dt);
  renderer.render(scene,camera);
}
function startGame() {
  if(started) return;
  initializeAudio(); audio?.resume?.();
  let spawnX=0;
  if(multiplayer?.playerId) {
    let seed=0; for(const character of multiplayer.playerId) seed=(seed*31+character.charCodeAt(0))>>>0;
    spawnX=((seed%5)-2)*0.58;
  }
  player.position.set(spawnX,0.62,11.8);
  player.velocity.set(0,0,0);
  yaw=0; pitch=0; elapsed=0;
  campaign=createCampaign();
  crusherUsed=false; crusherAnim=0; monsterStun=0; monsterAlert=0;
  monsterPos.set(0,0,-28); monster.group.position.set(0,0,-28); monster.group.visible=false;
  introCinematic=true; cinematicClock=0; cinematicStartX=spawnX; cinematicStartZ=11.8;
  localOperator.suit.color.set(avatarConfig.color || '#69776b');
  localOperator.group.visible=true;
  started=true; paused=false;
  for(const id of ['menu-screen','lobby-screen','waiting-screen','avatar-screen','settings-screen']) $(id)?.classList.remove('visible');
  ui.pause.classList.remove('visible');
  objective('INTRODUÇÃO: a equipa entra no complexo.');
  showMessage('TURNO 04 // REGISTO VISUAL DA EQUIPA',3);
  subtitle('A equipa avança pelo túnel. A missão começa quando chegarmos ao setor.',5);
}
function setupInput() {
  $('resume-button').addEventListener('click',()=>{paused=false;ui.pause.classList.remove('visible');if(!isTouchDevice)renderer.domElement.requestPointerLock?.();});
  $('restart-button').addEventListener('click',resetGame);
  document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement && !isTouchDevice && started && !gameOver && !ending){paused=true;ui.pause.classList.add('visible');}});
  document.addEventListener('mousemove',(e)=>{if(!document.pointerLockElement || paused)return;yaw-=e.movementX*0.0021*lookSensitivity;pitch-=e.movementY*0.0019*lookSensitivity;pitch=Math.max(-1.35,Math.min(1.35,pitch));});
  document.addEventListener('keydown',(e)=>{
    if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
    if(keys.has(e.code)) return; keys.add(e.code);
    if(e.code==='KeyF') {flashlightOn=!flashlightOn;flashlight.intensity=flashlightOn?12:0; tone(260,0.08,'square',0.04);}
    if(e.code==='KeyE') interact();
    if(e.code==='KeyC'||e.code==='ControlLeft'||e.code==='ControlRight') {crouched=true; if(hidden) hidden=false;}
    if(e.code==='KeyQ') beginEmitter();
    if(e.code==='Escape' && started && !gameOver && !ending) { paused=true;ui.pause.classList.add('visible');document.exitPointerLock?.(); }
  });
  document.addEventListener('keyup',(e)=>{keys.delete(e.code);if(e.code==='KeyQ') releaseEmitter();if(e.code==='KeyC'||e.code==='ControlLeft'||e.code==='ControlRight') {if(!hidden)crouched=false;}});
  renderer.domElement.addEventListener('mousedown',(e)=>{if(e.button===0 && document.pointerLockElement)beginEmitter();});
  renderer.domElement.addEventListener('click',()=>{if(started && !paused && !isTouchDevice && !document.pointerLockElement)renderer.domElement.requestPointerLock?.();});
  document.addEventListener('mouseup',(e)=>{if(e.button===0)releaseEmitter();});
  if(isTouchDevice) { document.body.classList.add('touch-device'); setupTouchControls(); }
  renderer.domElement.addEventListener('pointerdown',(e)=>{if(!isTouchDevice||e.pointerType==='mouse'||!started||paused)return;touchLookPointer=e.pointerId;lastTouchPoint={x:e.clientX,y:e.clientY};});
  document.addEventListener('pointermove',(e)=>{if(!isTouchDevice||e.pointerId!==touchLookPointer||!lastTouchPoint||paused)return;const dx=e.clientX-lastTouchPoint.x,dy=e.clientY-lastTouchPoint.y;lastTouchPoint={x:e.clientX,y:e.clientY};yaw-=dx*0.004*lookSensitivity;if(reduceCameraMotion)pitch-=dy*0.0025*lookSensitivity;pitch=Math.max(-1.25,Math.min(1.25,pitch));});
  document.addEventListener('pointerup',(e)=>{if(e.pointerId===touchLookPointer){touchLookPointer=null;lastTouchPoint=null;}});
  window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
}
setupInput();
multiplayer = setupMultiplayerUI({
  scene,
  getAvatar:()=>avatarConfig,
  setAvatar:value=>{avatarConfig=value;try{localStorage.setItem('ss-avatar',JSON.stringify(value));}catch{}},
  onStart:startGame,
  onGameEvent:(event,data)=>{
    if(event==='mission-complete' && multiplayer?.isHost) {
      const target=MISSION_LOCATIONS.find(mission=>mission.id===data.missionId);
      if(target && Math.hypot((Number(data.x)||0)-target.x,(Number(data.z)||0)-target.z)<3.2) applyMissionCompletion(target.id);
    }
    if(event==='mission-progress') applyMissionCompletion(data.missionId);
    if(event==='crusher-trigger'&&!crusherUsed){const result=containCampaignMonster(campaign);if(result.accepted){campaign=result.campaign;crusherUsed=true;crusherAnim=0;monsterStun=99;monsterState='stunned';showMessage('PRENSA H-09 // DESCIDA AUTORIZADA',2.5);objective('Entra no elevador de carga e aciona a subida.');}}
    if(event==='player-killed' && data.targetId===multiplayer?.playerId) killPlayer();
    if(multiplayer?.isHost && event==='sound-pulse') soundAt(new THREE.Vector3(data.x||0,0,data.z||0));
    if(multiplayer?.isHost && event==='overheat-whistle') {soundAt(new THREE.Vector3(data.x||0,0,data.z||0));monsterState='chase';monsterAlert=12;}
    if(multiplayer?.isHost && event==='stun-request') {
      const origin=new THREE.Vector3(data.x||0,0,data.z||0);
      const target=new THREE.Vector3(monsterPos.x,0,monsterPos.z);
      const direction=target.clone().sub(origin).normalize();
      const view=new THREE.Vector3(Math.sin(data.yaw||0),0,-Math.cos(data.yaw||0));
      if(origin.distanceTo(target)<7.2 && view.dot(direction)>0.42) {monsterStun=4;monsterState='stunned';soundAt(target);rumble(0.7,0.18,target);}
    }
  },
  onMonsterState:state=>{remoteMonsterSnapshot=state;},
  onSettings:value=>{
    audioVolume=value.volume/100; lookSensitivity=value.sensitivity/100; reduceCameraMotion=value.reduceMotion;
    const profile=getGraphicsProfile(value.quality,devicePixelRatio||1);
    renderer.setPixelRatio(profile.pixelRatio); renderer.shadowMap.enabled=profile.shadows; fillLight.castShadow=profile.shadows;
    fillLight.shadow.mapSize.set(profile.shadowMapSize,profile.shadowMapSize);
    if(fillLight.shadow.map){fillLight.shadow.map.dispose();fillLight.shadow.map=null;}
    fillLight.shadow.needsUpdate=true; renderer.setSize(innerWidth,innerHeight);
  }
});
ui.loading.classList.add('done');
setTimeout(()=>ui.loading.remove(),900);
animate();
