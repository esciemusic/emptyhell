import * as THREE from 'three';
import { PlayerMovementController } from './player/movement.js';
import { PlayerCameraController } from './player/camera.js';
import { selectInteractionTarget } from './player/interaction.js';
import { TraceEmitter } from './player/trace.js';
import { getInputCapabilities, shouldEnableTouchLook, shouldAutoPauseOnPointerLockLoss } from './player/input.js';
import { WorldClock, parseSavedWorldMinutes } from './world/clock.js';
import { getRoutineSegment } from './world/routine.js';
import { canPerceive, buildAwareness } from './world/perception.js';
import { createMemory, rememberObservation, learnFact, hasFact } from './world/knowledge.js';
import { shouldRunExpensiveUpdate, getRenderBudget, getShadowRefreshIntervalFrames, isSoftwareRenderer } from './world/performance.js';
import { getEverybodyAesthetic } from './world/aesthetic.js';
import { getSurfaceTreatment } from './world/surfaces.js';
import { getWorldLighting } from './world/lighting.js';
import { makeSurfaceTexture } from './world/textures.js';
import { isSimulationFrozen, simulationDelta, valueChanged, createCollider, removeCollider } from './world/frame-state.js';
import { createSoundscape } from './audio/soundscape.js';
import { MISSION_STORAGE_KEY, parseMissionProgress, serializeMissionProgress, currentObjective, missionProgressCount } from './world/missions.js';

const surfaceTreatment = getSurfaceTreatment();
const aesthetic = getEverybodyAesthetic({ reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches });
const scene = new THREE.Scene();
scene.background = new THREE.Color(aesthetic.palette.void);
scene.fog = new THREE.FogExp2(aesthetic.palette.atmosphere, 0.0062);

const camera = new THREE.PerspectiveCamera(aesthetic.camera.fov, innerWidth / innerHeight, 0.1, 900);
camera.position.set(0, 2.0, 8);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
const mobileViewport = window.matchMedia('(max-width: 800px), (pointer: coarse)').matches;
const inputCapabilities = getInputCapabilities({ width: innerWidth, coarsePointer: window.matchMedia('(pointer: coarse)').matches, maxTouchPoints: navigator.maxTouchPoints });
let renderBudget = getRenderBudget({ mobile: mobileViewport, devicePixelRatio, width: innerWidth, height: innerHeight });
renderer.setPixelRatio(renderBudget.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = mobileViewport ? 1.04 : 1.08;
renderer.shadowMap.autoUpdate = false; // refreshed on a timer in animate(); see shadowRefreshTimer
const glContext = renderer.getContext();
const debugRendererInfo = glContext.getExtension('WEBGL_debug_renderer_info');
const rendererName = debugRendererInfo ? glContext.getParameter(debugRendererInfo.UNMASKED_RENDERER_WEBGL) : '';
// A full shadow pass is cheap on a GPU but takes seconds under software
// rendering (headless CI), so refresh far less often there.
const shadowRefreshInterval = getShadowRefreshIntervalFrames(rendererName);
const softwareRenderer = isSoftwareRenderer(rendererName);
if (softwareRenderer) {
  renderer.shadowMap.enabled = false;
  renderBudget = getRenderBudget({ mobile: mobileViewport, devicePixelRatio, width: innerWidth, height: innerHeight, software: true });
  renderer.setPixelRatio(renderBudget.pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
}
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute('aria-label', 'EMPTYHELL game view. WASD move, mouse look, E observe, M map, Escape pause.');
document.querySelector('#game').appendChild(renderer.domElement);

// Procedural Montréal-winter soundscape: synthesized, no audio assets.
// Starts on the first user gesture (autoplay policy), never before.
const soundscape = createSoundscape();
window.__emptyhellAudio = soundscape;
const audioMuteButton = document.querySelector('#audio-mute');
const audioVolumeInput = document.querySelector('#audio-volume');
function syncAudioControls() {
  const { volume, muted } = soundscape.settings;
  if (audioMuteButton) {
    audioMuteButton.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
    audioMuteButton.setAttribute('aria-pressed', muted ? 'true' : 'false');
  }
  if (audioVolumeInput) audioVolumeInput.value = String(Math.round(volume * 100));
}
syncAudioControls();
audioMuteButton?.addEventListener('click', () => { soundscape.unlock(); soundscape.toggleMute(); syncAudioControls(); soundscape.ui('tick'); });
audioVolumeInput?.addEventListener('input', () => { soundscape.unlock(); soundscape.setVolume(Number(audioVolumeInput.value) / 100); syncAudioControls(); });
for (const gesture of ['pointerdown', 'keydown', 'touchstart']) {
  addEventListener(gesture, () => soundscape.unlock(), { passive: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) soundscape.suspend(); else soundscape.resume();
});

const hemi = new THREE.HemisphereLight(0x8fa8cc, 0x2a2438, mobileViewport ? 0.78 : 0.88);
scene.add(hemi);

const moon = new THREE.DirectionalLight(0xc9dcf4, mobileViewport ? 1.15 : 1.32);
moon.position.set(-80, 95, 60);
moon.castShadow = true;
moon.shadow.mapSize.set(renderBudget.shadowMapSize, renderBudget.shadowMapSize);
// Tight shadow frustum that follows the player (see animate): 768px over
// 360m was ~2 texels/metre of mush; 1024px over 140m reads as real shadow.
moon.shadow.camera.left = -70;
moon.shadow.camera.right = 70;
moon.shadow.camera.top = 70;
moon.shadow.camera.bottom = -70;
moon.shadow.bias = -0.0004;
moon.shadow.normalBias = 0.03;
scene.add(moon.target);
scene.add(moon);

const warm = new THREE.PointLight(0xffc78a, 7, 18, 2);
warm.position.set(12, 4, -8);
scene.add(warm);

// Cinematic sky dome: a low-contrast gradient keeps the winter city from reading as a flat black void.
const skyMaterial = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: { purpleColor: { value: new THREE.Color(0x3d3260) },
    topColor: { value: new THREE.Color(0x171b20) },
    horizonColor: { value: new THREE.Color(0x59636c) },
    bottomColor: { value: new THREE.Color(0x08090b) },
    horizonPower: { value: 1.35 }
  },
  vertexShader: `varying float vHeight; void main(){ vHeight = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor; uniform float horizonPower; varying float vHeight; void main(){ float h = clamp(vHeight * 0.5 + 0.5, 0.0, 1.0); float horizon = pow(1.0 - abs(vHeight), horizonPower); vec3 sky = mix(bottomColor, topColor, smoothstep(0.08, 0.82, h));
    sky = mix(sky, purpleColor, smoothstep(0.42, 0.12, h) * 0.45); sky = mix(sky, horizonColor, horizon * 0.72); gl_FragColor = vec4(sky,1.0); }`
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(440, 32, 16), skyMaterial);
skyDome.frustumCulled = false;
skyDome.renderOrder = -10;
scene.add(skyDome);

const maxAnisotropy = softwareRenderer ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
const bumpFactor = softwareRenderer ? 0 : 1;
const groundTex = makeSurfaceTexture(THREE, { kind:'concrete', repeat:[36,36], anisotropy:maxAnisotropy, seed:11 });
const asphaltTex = makeSurfaceTexture(THREE, { kind:'asphalt', repeat:[10,10], anisotropy:maxAnisotropy, seed:23 });
const concreteTex = makeSurfaceTexture(THREE, { kind:'concrete', repeat:[6,6], anisotropy:maxAnisotropy, seed:37 });
const snowTex = makeSurfaceTexture(THREE, { kind:'snow', repeat:[0.12,0.12], anisotropy:maxAnisotropy, seed:41 });
// ExtrudeGeometry UVs are shape metres, so brick tiling is world-scale:
// one 16-course tile every ~3.6m.
const brickTex = makeSurfaceTexture(THREE, { kind:'brick', repeat:[0.28,0.28], anisotropy:maxAnisotropy, seed:53 });
const groundMat = new THREE.MeshStandardMaterial({ color:0x55534e, roughness:.94, metalness:.02, map:groundTex, bumpMap:groundTex, bumpScale:.6*bumpFactor });
const asphaltMat = new THREE.MeshStandardMaterial({ color:0x2b2e33, roughness:surfaceTreatment.asphalt.roughness, metalness:surfaceTreatment.asphalt.metalness, map:asphaltTex, bumpMap:asphaltTex, bumpScale:.35*bumpFactor });
const sidewalkMat = new THREE.MeshStandardMaterial({ color:0x83837f, roughness:surfaceTreatment.concrete.roughness, metalness:surfaceTreatment.concrete.metalness, map:concreteTex, bumpMap:concreteTex, bumpScale:.4*bumpFactor });
const snowMat = new THREE.MeshStandardMaterial({ color:0xdde4ea, roughness:.9, metalness:0, map:snowTex, bumpMap:snowTex, bumpScale:1.4*bumpFactor });
const brickMat = new THREE.MeshStandardMaterial({ color:0x7a5a4e, roughness:.92, metalness:0, map:brickTex, bumpMap:brickTex, bumpScale:.5*bumpFactor });
const brickMatCool = new THREE.MeshStandardMaterial({ color:0x5d5a66, roughness:.92, metalness:0, map:brickTex, bumpMap:brickTex, bumpScale:.5*bumpFactor });
const brickMatWarm = new THREE.MeshStandardMaterial({ color:0x7d5f4c, roughness:.92, metalness:0, map:brickTex, bumpMap:brickTex, bumpScale:.5*bumpFactor });
const brickMatPale = new THREE.MeshStandardMaterial({ color:0x6e6862, roughness:.92, metalness:0, map:brickTex, bumpMap:brickTex, bumpScale:.5*bumpFactor });
const brickDarkMat = new THREE.MeshStandardMaterial({ color:0x4c4248, roughness:.92, metalness:0, map:brickTex, bumpMap:brickTex, bumpScale:.5*bumpFactor });
const concreteMat = new THREE.MeshStandardMaterial({ color:0x6a6d72, roughness:surfaceTreatment.concrete.roughness, metalness:surfaceTreatment.concrete.metalness, map:concreteTex, bumpMap:concreteTex, bumpScale:.4*bumpFactor });
const darkMat = new THREE.MeshStandardMaterial({ color:0x1c2024, roughness:.82 });
const glassMat = new THREE.MeshStandardMaterial({ color:0x29353e, roughness:surfaceTreatment.glass.roughness, metalness:surfaceTreatment.glass.metalness });
const windowDarkMat = new THREE.MeshStandardMaterial({ color:0x172027, roughness:.32, metalness:.08, emissive:0x071016, emissiveIntensity:.18 });
const windowWarmMat = new THREE.MeshStandardMaterial({ color:0x9a7a52, roughness:.3, metalness:.04, emissive:0xd98a3d, emissiveIntensity:.85 });

function box(w,h,d,mat,x,y,z,opts={}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  m.position.set(x,y,z);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  scene.add(m);
  return m;
}

function interactable(mesh, title, text) {
  mesh.userData.interaction = { title, text };
  interactables.push(mesh);
  return mesh;
}

function street(width, length, x, z, rotation=0) {
  const road = box(width, .05, length, asphaltMat, x, .02, z, { castShadow:false });
  road.rotation.y = rotation;
  return road;
}

function sidewalk(width, length, x, z, rotation=0) {
  const s = box(width, .12, length, sidewalkMat, x, .08, z, { castShadow:false });
  s.rotation.y = rotation;
  return s;
}

const colliders = [];
let simulationTime = 0;
const polygonColliders = [];
const collisionMeshes = [];
const playerRadius = 0.48;
const interactables = [];
const streetLights = [];
const livingWindows = [];
const livingWindowLights = [];

function addCollider(x, z, w, d, mesh=null) {
  const collider = createCollider(x, z, w, d);
  colliders.push(collider);
  if (mesh) collisionMeshes.push(mesh);
  return collider;
}

function addPolygonCollider(points, mesh=null) {
  const clean = points.filter((p,i) => i === 0 || p[0] !== points[i-1][0] || p[1] !== points[i-1][1]);
  const xs = clean.map(p => p[0]), zs = clean.map(p => p[1]);
  polygonColliders.push({
    points: clean,
    minX: Math.min(...xs) - playerRadius,
    maxX: Math.max(...xs) + playerRadius,
    minZ: Math.min(...zs) - playerRadius,
    maxZ: Math.max(...zs) + playerRadius
  });
  if (mesh) collisionMeshes.push(mesh);
}

function pointInPolygon(x, z, points) {
  let inside = false;
  for (let i=0, j=points.length-1; i<points.length; j=i++) {
    const [xi,zi]=points[i], [xj,zj]=points[j];
    const intersects = ((zi > z) !== (zj > z)) &&
      (x < (xj-xi) * (z-zi) / ((zj-zi) || Number.EPSILON) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointSegmentDistanceSq(px,pz,ax,az,bx,bz) {
  const vx=bx-ax, vz=bz-az;
  const wx=px-ax, wz=pz-az;
  const lenSq=vx*vx+vz*vz;
  const t=lenSq ? THREE.MathUtils.clamp((wx*vx+wz*vz)/lenSq,0,1) : 0;
  const dx=px-(ax+t*vx), dz=pz-(az+t*vz);
  return dx*dx+dz*dz;
}

function building(w,d,h,x,z,mat=brickMat) {
  const b = box(w,h,d,mat,x,h/2,z);
  const roof = box(w+.12,.12,d+.12,darkMat,x,h+.06,z);
  roof.castShadow = true;
  addCollider(x,z,w,d,b);

  // Street-facing Montréal residential rhythm: narrow windows, stacked entries, and exterior stairs.
  const frontZ = z - d/2 - .025;
  const rows = Math.max(2, Math.floor(h / 3.2));
  const columns = Math.max(2, Math.floor(w / 4.2));
  const windowMat = windowDarkMat;
  for (let row=0; row<rows; row++) {
    for (let col=0; col<columns; col++) {
      const wx = x - w/2 + 2.0 + col * ((w-4) / Math.max(1, columns-1));
      const wy = 2.0 + row * 3.0;
      if (wy < h-.8) {
        const lit = ((row * 17 + col * 31 + Math.round(x * 3)) % 9) === 0;
        (() => {
          const window = box(1.15,1.45,.08,lit ? windowWarmMat : windowMat,wx,wy,frontZ,{castShadow:false});
          livingWindows.push(window);
        })();
      }
    }
  }

  const doorMat = new THREE.MeshStandardMaterial({ color:0x17191c, roughness:.72 });
  const doorX = x + (w > 18 ? -w*.18 : 0);
  box(1.15,2.3,.1,doorMat,doorX,1.15,frontZ-.03,{castShadow:false});

  // Exterior steel stair and balcony language is used selectively, not on every building.
  if (h >= 11) {
    const railMat = new THREE.MeshStandardMaterial({ color:0x34383d, roughness:.72, metalness:.35 });
    const stepMat = new THREE.MeshStandardMaterial({ color:0x4a4d50, roughness:.86, metalness:.18 });
    const stairX = x + w*.18;
    const baseZ = frontZ - .9;
    for (let step=0; step<5; step++) {
      box(1.5,.16,.55,stepMat,stairX,0.18 + step*.28,baseZ - step*.42,{castShadow:true});
    }
    box(1.5,.08,.08,railMat,stairX,1.75,baseZ-2.1,{castShadow:true});
    box(.08,1.0,.08,railMat,stairX-.7,1.25,baseZ-2.1,{castShadow:true});
    box(.08,1.0,.08,railMat,stairX+.7,1.25,baseZ-2.1,{castShadow:true});

    // Shallow upper balcony: concrete/steel, recessed rather than ornamental.
    box(2.5,.12,.9,stepMat,stairX,3.45,frontZ-.55,{castShadow:true});
    box(2.5,.07,.07,railMat,stairX,4.35,frontZ-1.0,{castShadow:true});
    box(.07,.95,.07,railMat,stairX-1.2,3.9,frontZ-1.0,{castShadow:true});
    box(.07,.95,.07,railMat,stairX+1.2,3.9,frontZ-1.0,{castShadow:true});
  }

  return b;
}

function lamp(x,z) {
  const pole = box(.16,5,.16,darkMat,x,2.5,z);
  const light = new THREE.PointLight(0xffd7a3, 8.5, 14, 2);
  light.position.set(x,5,z);
  scene.add(light);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(.12,8,6), new THREE.MeshBasicMaterial({ color:0xffd7a3 }));
  bulb.position.set(x,4.93,z);
  bulb.castShadow = false;
  scene.add(bulb);
  streetLights.push({ light, bulb, base:8.5, seed:x * 7.13 + z * 3.71, restored:powerRestored });
  return pole;
}

/*
  VERIFIED GEOGRAPHIC FIRST-SECTOR REBUILD
  Source: Ville de Montréal road centerlines + Parc du Centenaire polygon.
  Local origin: official Parc du Centenaire anchor.
  Coordinates: x=east, z=-north, metres.
  Railway geometry is loaded separately from the verified municipal railway layer.
  The 1:1000 building sheet remains a building/parcel source only.
*/

function footprintBuilding(points, h, mat=brickMat) {
  if (!points || points.length < 4) return;
  // Small material variation keeps the verified block from reading like one repeated asset.
  // Geometry and authoritative footprints remain untouched.
  const seed = Math.abs(Math.round((points[0][0] * 17 + points[0][1] * 31)));
  const facadeMat = mat === brickMat
    ? [brickMat, brickMatCool, brickMatWarm, brickMatPale][seed % 4]
    : mat;
  const shape = new THREE.Shape();
  points.forEach(([x,z], i) => {
    const sy = -z;
    if (i === 0) shape.moveTo(x, sy);
    else shape.lineTo(x, sy);
  });
  const geom = new THREE.ExtrudeGeometry(shape, { depth:h, bevelEnabled:false, curveSegments:1 });
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, facadeMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.castShadow = !softwareRenderer;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const roof = new THREE.Mesh(new THREE.ShapeGeometry(shape), darkMat);
  roof.rotation.x = -Math.PI / 2;
  roof.position.y = h + .04;
  roof.receiveShadow = !mobileViewport;
  scene.add(roof);

  // Human-scale facade depth: restrained trim, sills and rooftop hardware.
  // Decorative elements never alter the verified footprint or collision geometry.
  const trimMat = new THREE.MeshStandardMaterial({ color:0x34383b, roughness:.72, metalness:.18 });
  const sillMat = new THREE.MeshStandardMaterial({ color:0x727477, roughness:.82, metalness:.04 });
  const facadeMinZ = Math.min(...points.map(p=>p[1]));
  const facadeMinX = Math.min(...points.map(p=>p[0]));
  const facadeMaxX = Math.max(...points.map(p=>p[0]));
  const frontZ = facadeMinZ - .055;
  const facadeW = Math.max(...points.map(p=>p[0])) - Math.min(...points.map(p=>p[0]));
  if (!mobileViewport && facadeW > 8) {
    box(Math.min(facadeW, 24), .11, .08, trimMat, (facadeMinX + facadeMaxX)/2, Math.max(2.2,h*.48), frontZ, {castShadow:false});
    box(Math.min(facadeW, 24), .08, .12, sillMat, (Math.min(...points.map(p=>p[0])) + Math.max(...points.map(p=>p[0])))/2, h-.42, frontZ, {castShadow:false});
  }

  const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
  const minX=Math.min(...xs), maxX=Math.max(...xs), minZ=Math.min(...zs), maxZ=Math.max(...zs);
  const w=maxX-minX, d=maxZ-minZ;
  addPolygonCollider(points, mesh);

  // Restrained Montréal residential facade language: windows, entries, and roof hardware.
  // Facade layering: shallow lintels/frames and occasional balcony slabs create
  // real depth cues while remaining decorative and outside the verified collider.
  const facadeDetailMat = new THREE.MeshStandardMaterial({ color:0x45494b, roughness:.78, metalness:.08 });
  const balconyMat = new THREE.MeshStandardMaterial({ color:0x3a3e40, roughness:.88, metalness:.12 });
  const rows=Math.max(2,Math.floor(h/3.2));
  const cols=Math.max(2,Math.min(6,Math.floor(w/4.5)));
  for(let row=0;row<rows;row++){
    const y=2.0+row*3.0;
    if(y>h-1.2) continue;
    for(let col=0;col<cols;col++){
      const x=minX+(col+1)*w/(cols+1);
      const win=box(1.15,.9,.06,glassMat,x,y,minZ-.035,{castShadow:false});
      win.receiveShadow=false;
      // Thin frame/sill reads at close range; disabled on mobile to preserve fill-rate.
      if (!mobileViewport) {
        box(1.28,.055,.045,facadeDetailMat,x,y-.49,minZ-.06,{castShadow:false});
        box(.055,.9,.045,facadeDetailMat,x-.62,y,minZ-.06,{castShadow:false});
        box(.055,.9,.045,facadeDetailMat,x+.62,y,minZ-.06,{castShadow:false});
      }
      const back=box(1.15,.9,.06,((row * 19 + col * 23 + Math.round(x * 2)) % 11 === 0) ? windowWarmMat : glassMat,x,y,maxZ+.035,{castShadow:false});
      back.receiveShadow=false;
    }
  }
  const sideRows=Math.max(1,Math.floor(d/7));
  for(let row=0;row<sideRows;row++){
    const y=2.2+row*3.0;
    if(y>h-1.0) continue;
    const z=minZ+(row+1)*d/(sideRows+1);
    const left=box(.06,.9,1.15,((row * 11 + Math.round(z * 2)) % 10 === 0) ? windowWarmMat : glassMat,minX-.035,y,z,{castShadow:false});
    left.receiveShadow=false;
    const right=box(.06,.9,1.15,((row * 13 + Math.round(z * 2)) % 10 === 0) ? windowWarmMat : glassMat,maxX+.035,y,z,{castShadow:false});
    right.receiveShadow=false;
  }
  const door=box(1.15,2.2,.08,darkMat,(minX+maxX)/2,1.1,minZ-.06,{castShadow:false});
  door.receiveShadow=false;
  if (!mobileViewport) {
    const canopy=box(1.45,.08,.58,balconyMat,(minX+maxX)/2,2.28,minZ-.28,{castShadow:true});
    canopy.rotation.x=0;
    box(1.2,.06,.08,facadeDetailMat,(minX+maxX)/2,1.98,minZ-.13,{castShadow:false});
  }
  const chimney=box(.7,.9,.7,darkMat,maxX-w*.18,h+.45,minZ+d*.18,{castShadow:true});
  return mesh;
}


// FINAL VISUAL DENSITY LAYER
// Decorative only: no verified geometry, collision, progression, or railway changes.
const detailMat = new THREE.MeshStandardMaterial({ color:0x363a3c, roughness:.9, metalness:.08 });
const rustMat = new THREE.MeshStandardMaterial({ color:0x554a43, roughness:.96, metalness:.12 });
function facadeDetail(x,z,h=1.0,kind='pipe',rot=0){
  if (mobileViewport && kind !== 'light') return;
  if(kind==='pipe'){
    const p=box(.07,h,.07,detailMat,x,h/2,z,{castShadow:false}); p.rotation.y=rot;
  } else if(kind==='vent'){
    const v=box(.5,.34,.08,detailMat,x,.55,z,{castShadow:false}); v.rotation.y=rot;
  } else {
    const s=box(.18,.18,.18,rustMat,x,.18,z,{castShadow:false}); s.rotation.y=rot;
  }
}
for(const p of [[-12,14,2.4,'pipe',0],[36,31,2.0,'vent',Math.PI/2],[79,-27,2.8,'pipe',0],[132,-76,1.8,'vent',0],[205,-39,2.3,'pipe',Math.PI/2]]) facadeDetail(...p);

// Sparse winter residue at human scale: footprints/packed tracks are represented as
// shallow marks rather than decals, keeping the scene readable on mobile.
if(!mobileViewport){
  const trackMat=new THREE.MeshStandardMaterial({color:0x777b79,roughness:1,metalness:0});
  for(const p of [[-14,19,.42,.12,.08],[4,37,.5,.14,-.1],[47,25,.46,.13,.12],[94,-24,.5,.14,-.08],[146,-72,.44,.12,.1]]){
    const mark=box(p[2],.006,p[3],trackMat,p[0],.055,p[1],{castShadow:false});
    mark.rotation.y=p[4];
  }
}

let worldReady = false;

const WORLD = {
  // Verified first-sector envelope from the authoritative road centerlines.
  // Padding keeps the map/world edge from clipping the outermost verified segments.
  minX: -300, maxX: 500, minZ: -420, maxZ: 220,
  parkAnchor: { x: 0, z: 0 }
};

const VERIFIED_ROADS = [["Avenue Stuart",[400.78,189.879],[267.603,134.144]],["Avenue Stuart",[267.603,134.144],[261.014,131.355]],["Avenue Stuart",[261.014,131.355],[254.364,128.653]],["Avenue Stuart",[254.364,128.653],[41.008,40.381]],["Avenue Stuart",[41.008,40.381],[-29.568,11.112]],["Avenue Stuart",[-29.568,11.112],[-35.844,8.686]],["Avenue Stuart",[-35.844,8.686],[-42.097,6.231]],["Avenue Stuart",[-42.097,6.231],[-114.37,-23.545]],["Avenue Stuart",[-114.37,-23.545],[-273.133,-89.388]],["Avenue Wiseman",[425.731,131.604],[292.166,76.438]],["Avenue Wiseman",[292.166,76.438],[285.013,73.476]],["Avenue Wiseman",[285.013,73.476],[277.971,70.618]],["Avenue Wiseman",[277.971,70.618],[-12.164,-48.49]],["Avenue Wiseman",[-12.164,-48.49],[-18.185,-51.004]],["Avenue Wiseman",[-18.185,-51.004],[-255.53,-148.543]],["Rue Saint-Roch",[113.879,-350.873],[91.616,-296.848]],["Rue Saint-Roch",[91.616,-296.848],[89.296,-291.588]],["Rue Saint-Roch",[89.296,-291.588],[87.03,-286.417]],["Rue Saint-Roch",[87.03,-286.417],[66.352,-236.772]],["Rue Saint-Roch",[66.352,-236.772],[63.735,-230.739]],["Rue Saint-Roch",[63.735,-230.739],[61.584,-225.821]],["Rue Saint-Roch",[61.584,-225.821],[40.914,-176.336]],["Rue Saint-Roch",[40.914,-176.336],[38.727,-170.848]],["Rue Saint-Roch",[38.727,-170.848],[36.518,-165.235]],["Rue Saint-Roch",[36.518,-165.235],[16.087,-116.22]],["Rue Saint-Roch",[16.087,-116.22],[13.702,-110.369]],["Rue Saint-Roch",[13.702,-110.369],[11.393,-104.719]],["Rue Saint-Roch",[11.393,-104.719],[-10.069,-53.394]],["Rue Saint-Roch",[-10.069,-53.394],[-12.164,-48.49]],["Rue Saint-Roch",[-12.164,-48.49],[-14.3,-43.403]],["Rue Saint-Roch",[-14.3,-43.403],[-33.634,2.941]],["Rue Saint-Roch",[-33.634,2.941],[-35.844,8.686]],["Rue Saint-Roch",[-35.844,8.686],[-38.295,14.822]],["Rue Saint-Roch",[-38.295,14.822],[-54.643,53.536]],["Rue Saint-Roch",[-54.643,53.536],[-57.02,59.352]],["Rue Saint-Roch",[-57.02,59.352],[-59.295,65.027]],["Rue Saint-Roch",[-59.295,65.027],[-81.022,117.117]],["Rue Saint-Roch",[-85.311,127.52],[-81.022,117.117]],["Avenue Champagneur",[475.081,11.032],[342.266,-44.163]],["Avenue Champagneur",[342.266,-44.163],[335.384,-47.068]],["Avenue Champagneur",[335.384,-47.068],[328.822,-49.954]],["Avenue Champagneur",[328.822,-49.954],[45.211,-168.005]],["Avenue Champagneur",[45.211,-168.005],[38.727,-170.848]],["Avenue Champagneur",[38.727,-170.848],[7.78,-183.527]],["Avenue Champagneur",[7.78,-183.527],[-203.824,-271.987]],["Avenue Bloomfield",[360.513,-107.152],[353.632,-109.82]],["Avenue Bloomfield",[353.632,-109.82],[70.558,-227.791]],["Avenue Bloomfield",[70.558,-227.791],[63.735,-230.739]],["Avenue Bloomfield",[63.735,-230.739],[57.287,-233.572]],["Avenue Bloomfield",[57.287,-233.572],[40.51,-240.872]],["Avenue Bloomfield",[40.51,-240.872],[-144.13,-317.832]],["Avenue Bloomfield",[-144.13,-317.832],[-178.624,-332.423]],["Avenue Bloomfield",[396.508,-92.461],[367.572,-104.429]],["Avenue Bloomfield",[367.572,-104.429],[360.513,-107.152]],["Avenue De L'Épée",[385.778,-167.647],[378.74,-170.346]],["Avenue De L'Épée",[378.74,-170.346],[95.708,-288.967]],["Avenue De L'Épée",[95.708,-288.967],[89.296,-291.588]],["Avenue De L'Épée",[89.296,-291.588],[82.213,-294.468]],["Avenue De L'Épée",[82.213,-294.468],[-153.669,-393.144]],["Avenue Ogilvy",[383.797,-162.785],[363.036,-112.92]],["Avenue Ogilvy",[363.036,-112.92],[360.513,-107.152]],["Avenue Ogilvy",[360.513,-107.152],[358.004,-101.409]],["Avenue Ogilvy",[358.004,-101.409],[337.829,-52.774]],["Avenue Ogilvy",[337.829,-52.774],[335.384,-47.068]],["Avenue Ogilvy",[335.384,-47.068],[333.028,-41.323]],["Avenue Ogilvy",[333.028,-41.323],[313.092,6.841]],["Avenue Ogilvy",[313.092,6.841],[310.518,13.067]],["Avenue Ogilvy",[310.518,13.067],[307.97,19.213]],["Avenue Ogilvy",[307.97,19.213],[287.374,67.797]],["Avenue Ogilvy",[287.374,67.797],[285.013,73.476]],["Avenue Ogilvy",[285.013,73.476],[282.705,79.188]],["Avenue Ogilvy",[282.705,79.188],[263.272,125.933]],["Avenue Ogilvy",[263.272,125.933],[261.014,131.355]],["Avenue Ogilvy",[261.014,131.355],[258.562,137.404]],["Avenue Ogilvy",[258.562,137.404],[242.09,176.628]],["Avenue Ogilvy",[242.09,176.628],[239.735,182.071]]];
const PARK_POLYGON = [[14.119,-15.454],[-11.819,-26.105],[-13.536,-26.778],[-25.077,0.621],[-25.19,0.916],[-25.279,1.22],[-25.342,1.53],[-25.378,1.844],[-25.389,2.16],[-25.373,2.476],[-25.33,2.79],[-25.261,3.098],[-25.167,3.4],[-25.048,3.693],[-24.905,3.975],[-24.738,4.244],[-24.55,4.499],[-24.341,4.736],[-24.113,4.955],[-23.867,5.155],[-23.606,5.333],[-23.33,5.489],[-23.043,5.621],[1.194,15.56],[10.291,-6.271],[10.552,-6.898],[11.484,-9.132],[14.119,-15.454]];
/*
  DETERMINISTIC WINTER WEATHER
  Snow is a 3D world effect, not a map/UI layer. The seed is fixed so browser
  QA renders remain reproducible while the fall/wind motion stays continuous.
*/
const snowCount = mobileViewport ? 700 : 1400;
const snowPositions = new Float32Array(snowCount * 3);
const snowVelocity = new Float32Array(snowCount);
const snowDrift = new Float32Array(snowCount);
function seededUnit(i) {
  const v = Math.sin((i + 1) * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}
for (let i=0;i<snowCount;i++) {
  snowPositions[i*3] = WORLD.minX + seededUnit(i*3) * (WORLD.maxX-WORLD.minX);
  snowPositions[i*3+1] = 1.5 + seededUnit(i*3+1) * 38;
  snowPositions[i*3+2] = WORLD.minZ + seededUnit(i*3+2) * (WORLD.maxZ-WORLD.minZ);
  snowVelocity[i] = 1.6 + seededUnit(i+1000) * 2.2;
  snowDrift[i] = (seededUnit(i+2000) - .5) * .65;
}
const snowGeometry = new THREE.BufferGeometry();
snowGeometry.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
const snowMaterial = new THREE.PointsMaterial({
  color:0xe4e7e6,
  size: mobileViewport ? .065 : .085,
  transparent:true,
  opacity:.68,
  depthWrite:false,
  sizeAttenuation:true
});
const snowField = new THREE.Points(snowGeometry, snowMaterial);
snowField.renderOrder = 2;

// Physical winter cues: snowbanks and compacted edge snow make the weather read from the ground,
// not only from falling particles. Visual-only overlays.
const snowBankMat = new THREE.MeshStandardMaterial({ color:0xbfc4c4, roughness:.98, metalness:.005 });
const iceMat = new THREE.MeshStandardMaterial({ color:0x9ea9ad, roughness:.22, metalness:.08, transparent:true, opacity:.48 });
function winterEdge(x,z,w,d,rot=0){
  const bank=box(w,.28,d,snowBankMat,x,.14,z,{castShadow:!mobileViewport});
  bank.rotation.y=rot;
  if(!mobileViewport){
    const ice=box(w*.72,.012,d*.62,iceMat,x,.018,z,{castShadow:false});
    ice.rotation.y=rot;
  }
}
for(const p of [
  [-40,28,7,.85,.08],[31,42,8,.8,-.12],[72,-8,6,.75,.16],
  [119,-55,7,.8,-.08],[172,-108,8,.82,.1],[244,57,9,.85,-.14]
]) winterEdge(p[0],p[1],p[2],p[3],p[4]);

// A few deterministic compacted-snow patches break up the perfect sidewalk surface.
const compactSnowMat=new THREE.MeshStandardMaterial({color:0x8f9493,roughness:.99,metalness:0});
for(const p of [[-31,34,1.8,.75],[18,47,2.4,.8],[66,-2,1.6,.7],[109,-48,2.1,.8],[160,-102,2.5,.78],[248,61,1.9,.72]]){
  const patch=box(p[2],.018,p[3],compactSnowMat,p[0],.012,p[1],{castShadow:false});
  patch.rotation.y=((p[0]*.07+p[1]*.11)%1.2)-.6;
}

snowField.frustumCulled = false;
scene.add(snowField);

function updateSnow(dt) {
  const positions = snowGeometry.attributes.position.array;
  for (let i=0;i<snowCount;i++) {
    const p=i*3;
    positions[p+1] -= snowVelocity[i] * dt;
    positions[p] += snowDrift[i] * dt;
    positions[p+2] += .12 * dt;
    if (positions[p+1] < .15) {
      positions[p] = WORLD.minX + seededUnit(i*3 + Math.floor(simulationTime)) * (WORLD.maxX-WORLD.minX);
      positions[p+1] = 32 + seededUnit(i*5 + 17) * 8;
      positions[p+2] = WORLD.minZ + seededUnit(i*7 + 31) * (WORLD.maxZ-WORLD.minZ);
    }
    if (positions[p] > WORLD.maxX + 4) positions[p] = WORLD.minX;
    if (positions[p] < WORLD.minX - 4) positions[p] = WORLD.maxX;
    if (positions[p+2] > WORLD.maxZ + 4) positions[p+2] = WORLD.minZ;
  }
  snowGeometry.attributes.position.needsUpdate = true;
}



function verifiedRoadSegment(a, b, width=8.2) {
  const dx=b[0]-a[0], dz=b[1]-a[1];
  const length=Math.hypot(dx,dz);
  if (length < 1) return;
  const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2;
  const rotation=Math.atan2(dx,dz);
  street(width,length,x,z,rotation);
  sidewalk(1.7,length,x + Math.cos(rotation)*5.0,z - Math.sin(rotation)*5.0,rotation);
  sidewalk(1.7,length,x - Math.cos(rotation)*5.0,z + Math.sin(rotation)*5.0,rotation);
}


for (const road of VERIFIED_ROADS) verifiedRoadSegment(road[1],road[2]);

// Environmental realism layer: curbs, compressed snow and subtle road wear.
// These are visual-only overlays; authoritative road centerlines remain unchanged.
const curbMat = new THREE.MeshStandardMaterial({ color:0x5f6263, roughness:.9, metalness:.015 });
const slushMat = new THREE.MeshStandardMaterial({ color:0x9b9d9a, roughness:.96, metalness:.01, transparent:true, opacity:.92 });
const roadWearMat = new THREE.MeshStandardMaterial({ color:0x34383b, roughness:.9, metalness:.02 });

function streetEdgeDetail(a,b) {
  const dx=b[0]-a[0], dz=b[1]-a[1];
  const len=Math.hypot(dx,dz);
  if (len<8) return;
  const rot=Math.atan2(dx,dz);
  const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2;
  for (const side of [-1,1]) {
    const edgeX=x + Math.cos(rot)*side*4.15;
    const edgeZ=z - Math.sin(rot)*side*4.15;
    const curb=box(.22,.16,len,curbMat,edgeX,.11,edgeZ,{castShadow:false});
    curb.rotation.y=rot;
    const slush=box(.55,.055,len*.92,slushMat,x + Math.cos(rot)*side*4.52,.055,z - Math.sin(rot)*side*4.52,{castShadow:false});
    slush.rotation.y=rot;
  }
  // Two restrained dark wear bands create tire-worn depth without painted lane markings.
  for (const lateral of [-1.15,1.15]) {
    const wear=box(.22,.008,len*.88,roadWearMat,x + Math.cos(rot)*lateral,.049,z - Math.sin(rot)*lateral,{castShadow:false});
    wear.rotation.y=rot;
  }
}
for (const road of VERIFIED_ROADS) streetEdgeDetail(road[1],road[2]);

// Grounded environmental composition: deterministic wet/grime patches sit below
// the player and keep large asphalt/sidewalk planes from reading as sterile.
// They are decorative only and never affect collision or authoritative geometry.
const wetMat = new THREE.MeshStandardMaterial({
  color:0x303438, roughness:.38, metalness:.08, transparent:true, opacity:.34
});
const grimeMat = new THREE.MeshStandardMaterial({
  color:0x555756, roughness:.98, metalness:0, transparent:true, opacity:.26
});
const surfacePatches = [
  [-54,24,5.2,1.1,.14], [8,39,3.8,.72,-.22], [58,-18,6.5,.9,.08],
  [103,-67,4.2,.8,-.16], [158,-119,5.8,1.0,.12], [231,47,4.6,.85,-.18],
  [-92,-52,6.0,.9,.1], [292,84,4.4,.75,-.08]
];
for (const [x,z,w,d,rot] of surfacePatches) {
  const patch=box(w,.006,d,wetMat,x,.052,z,{castShadow:false});
  patch.rotation.y=rot;
}
const sidewalkPatches = [
  [-27,17,1.4,.45,.2], [28,35,1.8,.5,-.1], [84,-25,1.3,.4,.16],
  [137,-74,1.6,.48,-.2], [199,-31,1.5,.42,.1]
];
for (const [x,z,w,d,rot] of sidewalkPatches) {
  const patch=box(w,.004,d,grimeMat,x,.142,z,{castShadow:false});
  patch.rotation.y=rot;
}


const parkShape = new THREE.Shape();
PARK_POLYGON.forEach(([x,z],i) => i ? parkShape.lineTo(x,z) : parkShape.moveTo(x,z));
const parkMesh = new THREE.Mesh(new THREE.ShapeGeometry(parkShape),snowMat);
parkMesh.rotation.x = -Math.PI/2;
parkMesh.position.y = .14;
parkMesh.receiveShadow = true;
scene.add(parkMesh);

// VERIFIED RAILWAY LAYER
// Primary source: Ville de Montréal Voies ferrées 3D 2020 / CARTO-FER-VOIE.
// Runtime layer has already passed the two-source reconciliation gate.
// One municipal "En construction" feature is held out; Québec-only reference
// segments do not override the authoritative Montréal geometry.
const railBedMat = new THREE.MeshStandardMaterial({ color:0x25282b, roughness:.96, metalness:.04 });
const railMat = new THREE.MeshStandardMaterial({ color:0x62676b, roughness:.42, metalness:.72 });
const sleeperMat = new THREE.MeshStandardMaterial({ color:0x3a302a, roughness:.95, metalness:.02 });

function addRailPolyline(points) {
  if (!Array.isArray(points) || points.length < 2) return;
  const clean = points.filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (clean.length < 2) return;

  const bed = [];
  const leftRail = [];
  const rightRail = [];
  const sleepers = [];

  for (let i=0;i<clean.length;i++) {
    const prev = clean[Math.max(0,i-1)];
    const next = clean[Math.min(clean.length-1,i+1)];
    const tx = next[0]-prev[0], tz = next[1]-prev[1];
    const len = Math.hypot(tx,tz) || 1;
    const nx = -tz/len, nz = tx/len;
    bed.push([clean[i][0]-nx*1.35, clean[i][1]-nz*1.35], [clean[i][0]+nx*1.35, clean[i][1]+nz*1.35]);
    leftRail.push([clean[i][0]-nx*.72, .19, clean[i][1]-nz*.72]);
    rightRail.push([clean[i][0]+nx*.72, .19, clean[i][1]+nz*.72]);
  }

  const bedPositions=[];
  for(let i=0;i<clean.length-1;i++){
    const a=bed[i*2], b=bed[i*2+2], c=bed[i*2+3], d=bed[i*2+1];
    bedPositions.push(a[0],.07,a[1], b[0],.07,b[1], d[0],.07,d[1], b[0],.07,b[1], c[0],.07,c[1], d[0],.07,d[1]);
  }
  const bedGeom=new THREE.BufferGeometry();
  bedGeom.setAttribute('position',new THREE.Float32BufferAttribute(bedPositions,3));
  bedGeom.computeVertexNormals();
  const bedMesh=new THREE.Mesh(bedGeom,railBedMat);
  bedMesh.receiveShadow=true;
  scene.add(bedMesh);

  function addRailLine(points) {
    const geom=new THREE.BufferGeometry();
    geom.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));
    const line=new THREE.Line(geom,railMat);
    line.frustumCulled=true;
    scene.add(line);
  }
  addRailLine(leftRail);
  addRailLine(rightRail);

  let total=0;
  for(let i=0;i<clean.length-1;i++) total += Math.hypot(clean[i+1][0]-clean[i][0],clean[i+1][1]-clean[i][1]);
  const sleeperCount=Math.max(1,Math.floor(total/5));
  const sleeperGeom=new THREE.BoxGeometry(2.25,.12,.18);
  const inst=new THREE.InstancedMesh(sleeperGeom,sleeperMat,sleeperCount);
  inst.castShadow=true;
  inst.receiveShadow=true;
  const matrix=new THREE.Matrix4();
  let distance=0, nextSleeper=2.5, index=0;
  for(let i=0;i<clean.length-1 && index<sleeperCount;i++){
    const ax=clean[i][0], az=clean[i][1], bx=clean[i+1][0], bz=clean[i+1][1];
    const dx=bx-ax, dz=bz-az, seg=Math.hypot(dx,dz);
    if(!seg) continue;
    while(nextSleeper <= distance+seg && index<sleeperCount){
      const t=(nextSleeper-distance)/seg;
      const x=ax+dx*t, z=az+dz*t;
      const angle=Math.atan2(dx,dz);
      matrix.compose(new THREE.Vector3(x,.13,z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),angle),new THREE.Vector3(1,1,1));
      inst.setMatrixAt(index++,matrix);
      nextSleeper+=5;
    }
    distance+=seg;
  }
  inst.count=index;
  inst.instanceMatrix.needsUpdate=true;
  scene.add(inst);
}

async function loadVerifiedRailway() {
  try {
    const response=await fetch('./data/first_sector_railway_runtime.json');
    if(!response.ok) throw new Error('railway layer HTTP '+response.status);
    const data=await response.json();
    addRailwayToMap(data.features || []);
    for(const feature of data.features || []) {
      const geometry=feature.geometry_local_m;
      if(!geometry) continue;
      if(geometry.type==='LineString') addRailPolyline(geometry.coordinates);
      if(geometry.type==='MultiLineString') {
        for(const line of geometry.coordinates || []) addRailPolyline(line);
      }
    }
    console.info('EMPTYHELL railway layer loaded',data.metadata || {});
  } catch(error) {
    console.error('EMPTYHELL railway layer failed to load',error);
  }
}
loadVerifiedRailway();

// Verified park perimeter, kept as low concrete edging.
// Do not use the road helper here: it would incorrectly create sidewalks around the park.
for (let i=0;i<PARK_POLYGON.length-1;i++) {
  const a=PARK_POLYGON[i], b=PARK_POLYGON[i+1];
  const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
  if (len < .5) continue;
  const angle=Math.atan2(dx,dz);
  const edge=box(.22,.08,len,concreteMat,(a[0]+b[0])/2,.20,(a[1]+b[1])/2,{castShadow:false});
  edge.rotation.y=angle;
}

// Park paths remain subordinate to the verified footprint.
street(2.2,26, -6, -4, .1);
street(2.2,30, -9, 2, Math.PI/2-.12);

interactable(
  box(1.6,1.7,.7,brickDarkMat,-15,.85,8),
  'MICRO-LIBRARY',
  'A small neighbourhood library in the park. A place for exchange, pause, and ordinary life.'
);
interactable(
  box(1.6,1.7,.7,brickDarkMat,5,.85,7),
  'MICRO-LIBRARY',
  'Another small community library. The object is simple; the fact that it is here matters.'
);
interactable(
  box(5,.08,.8,glassMat,-3,1.0,9),
  'TERRE EN VUE',
  'A park artwork marker. The first slice records the place without turning it into exposition.'
);

const discoveryStorageKey = 'emptyhell.discovery.v1';
const routeStorageKey = 'emptyhell.route.v1';
const transmissionStorageKey = 'emptyhell.transmission.v1';
const savedRoute = (() => {
  try {
    return localStorage.getItem(routeStorageKey) === 'reached';
  } catch {
    return false;
  }
})();
const savedTransmission = (() => {
  try {
    return localStorage.getItem(transmissionStorageKey) === 'complete';
  } catch {
    return false;
  }
})();
const encounterStorageKey = 'emptyhell.encounter.v1';
const doorStorageKey = 'emptyhell.door.v1';
const fragmentStorageKey = 'emptyhell.fragment.v1';
const trailStorageKey = 'emptyhell.trail.v1';
const powerStorageKey = 'emptyhell.power.v1';
const accessStorageKey = 'emptyhell.access.v1';
const chamberStorageKey = 'emptyhell.chamber.v1';
const descentStorageKey = 'emptyhell.descent.v1';
const sublevelStorageKey = 'emptyhell.sublevel.v1';
const lowerSignalStorageKey = 'emptyhell.lower-signal.v1';
const savedEncounter = (() => {
  try {
    return localStorage.getItem(encounterStorageKey) === 'complete';
  } catch {
    return false;
  }
})();
let transmissionComplete = savedTransmission;
let encounterComplete = savedEncounter;
const savedDoor = (() => {
  try {
    return localStorage.getItem(doorStorageKey) === 'open';
  } catch {
    return false;
  }
})();
let doorOpen = savedDoor;
const savedFragment = (() => {
  try {
    return localStorage.getItem(fragmentStorageKey) === 'found';
  } catch {
    return false;
  }
})();
let fragmentFound = savedFragment;
const savedTrail = (() => {
  try {
    return localStorage.getItem(trailStorageKey) === 'reached';
  } catch {
    return false;
  }
})();
let trailReached = savedTrail;
const savedPower = (() => {
  try {
    return localStorage.getItem(powerStorageKey) === 'restored';
  } catch {
    return false;
  }
})();
let powerRestored = savedPower;
const savedAccess = (() => {
  try {
    return localStorage.getItem(accessStorageKey) === 'open';
  } catch {
    return false;
  }
})();
let accessOpen = savedAccess;
const savedChamber = (() => {
  try { return localStorage.getItem(chamberStorageKey) === 'heard'; } catch { return false; }
})();
let chamberHeard = savedChamber;
const savedDescent = (() => { try { return localStorage.getItem(descentStorageKey) === 'open'; } catch { return false; } })();
let descentOpen = savedDescent;
const savedSublevel = (() => { try { return localStorage.getItem(sublevelStorageKey) === 'entered'; } catch { return false; } })();
let sublevelEntered = savedSublevel;
const savedLowerSignal = (() => { try { return localStorage.getItem(lowerSignalStorageKey) === 'heard'; } catch { return false; } })();
let lowerSignalHeard = savedLowerSignal;
const missionProgress = parseMissionProgress((() => { try { return localStorage.getItem(MISSION_STORAGE_KEY); } catch { return null; } })());
function saveMissionProgress() { try { localStorage.setItem(MISSION_STORAGE_KEY, serializeMissionProgress(missionProgress)); } catch {} }
warm.intensity = powerRestored ? 24 : 16;
const savedDiscovery = (() => {
  try {
    const raw = localStorage.getItem(discoveryStorageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
})();

const discoveryState = {
  found: new Set(savedDiscovery),
  total: 3
};
const worldStatus = document.querySelector('#world-status');
const objectiveHud = document.querySelector('#objective-hud');
const objectiveTitle = document.querySelector('#objective-title');
const objectiveDetail = document.querySelector('#objective-detail');

// Powered utility enclosure: a physical next-layer space, not a floating marker.
const utilityWallMat = new THREE.MeshStandardMaterial({ color:0x3b3f42, roughness:.94, metalness:.08 });
const utilityRoofMat = new THREE.MeshStandardMaterial({ color:0x272b2e, roughness:.9, metalness:.12 });
box(8,.18,8,utilityRoofMat,382,3.15,-208,{castShadow:true});
box(.35,3.0,8,utilityWallMat,377.85,1.5,-208,{castShadow:true});
box(.35,3.0,8,utilityWallMat,386.15,1.5,-208,{castShadow:true});
box(8,3.0,.35,utilityWallMat,382,1.5,-212,{castShadow:true});
box(3.05,3.0,.35,utilityWallMat,379.5,1.5,-204,{castShadow:true});
box(3.05,3.0,.35,utilityWallMat,384.5,1.5,-204,{castShadow:true});
addCollider(377.85,-208,.35,8);
addCollider(386.15,-208,.35,8);
addCollider(382,-212,8,.35);
addCollider(379.5,-204,3.05,.35);
addCollider(384.5,-204,3.05,.35);
const chamberLight = new THREE.PointLight(0x7b5cff, accessOpen ? 1.4 : 0, 10, 2);
chamberLight.position.set(382,2.4,-209);
scene.add(chamberLight);
const chamberReceiver = interactable(
  box(.75,1.2,.5,darkMat,382,1.05,-209),
  chamberHeard ? 'RECEIVER / QUIET' : 'RECEIVER / LISTEN',
  chamberHeard
    ? 'The chamber has gone quiet. The signal has moved deeper into Montréal.'
    : 'The receiver is close enough to hear now. Stay with it.'
);
chamberReceiver.visible = accessOpen;
chamberReceiver.userData.chamberState = chamberHeard ? 'heard' : 'active';
const descentHatch = interactable(
  box(1.8,.12,1.8,utilityRoofMat,382,.08,-210.2),
  descentOpen ? 'DESCENT / OPEN' : 'DESCENT / SEALED',
  descentOpen
    ? 'The hatch is open. The signal continues below the active slice.'
    : 'A second vibration is coming from beneath the chamber.'
);
descentHatch.visible = chamberHeard;
descentHatch.userData.descentState = descentOpen ? 'open' : 'active';
const descentCollider = { minX:381.1, maxX:382.9, minZ:-211.1, maxZ:-209.3 };
if (!descentOpen && chamberHeard) colliders.push(descentCollider);

// Fictional gameplay space below the verified surface slice. This is an explicit game layer, not a claim about a real Montréal structure.
const sublevelWallMat = new THREE.MeshStandardMaterial({ color:0x24292d, roughness:.9, metalness:.14 });
const sublevelFloorMat = new THREE.MeshStandardMaterial({ color:0x171b1e, roughness:1, metalness:.05 });
box(7,.18,22,sublevelFloorMat,382,.02,-221,{castShadow:false});
box(.35,3,22,sublevelWallMat,378.3,1.5,-221);
box(.35,3,22,sublevelWallMat,385.7,1.5,-221);
box(7,3,.35,sublevelWallMat,382,1.5,-232);
const sublevelLight = new THREE.PointLight(0x5139a8, sublevelEntered ? .9 : 0, 12, 2);
sublevelLight.position.set(382,2.2,-222);
scene.add(sublevelLight);
const lowerTunnelMat = new THREE.MeshStandardMaterial({ color:0x30343a, roughness:.86, metalness:.12 });
const lowerCableMat = new THREE.MeshStandardMaterial({ color:0x11151a, roughness:.72, metalness:.2 });
const lowerGlowMat = new THREE.MeshStandardMaterial({ color:0x2b1b48, roughness:.38, metalness:.18, emissive:0x5a2fa0, emissiveIntensity:.55 });

// Physical lower corridor: walls/ceiling and a short service tunnel with a gated receiver bay.
box(7,.18,34,sublevelFloorMat,382,.02,-227,{castShadow:false});
const lowerLeftWall=box(.35,3,34,sublevelWallMat,378.3,1.5,-227);
const lowerRightWall=box(.35,3,34,sublevelWallMat,385.7,1.5,-227);
const lowerCeiling=box(7,.22,34,sublevelWallMat,382,3.05,-227,{castShadow:false});
addCollider(378.3,-227,.35,34,lowerLeftWall);
addCollider(385.7,-227,.35,34,lowerRightWall);
addCollider(382,-244,7,.35,lowerCeiling);
for (let i=0;i<6;i++) {
  const z=-213-i*4.4;
  const cable=box(.08,.08,4,lowerCableMat,378.8,2.65,z,{castShadow:false});
  cable.rotation.y=Math.PI/2;
}
const lowerGate=box(6,2.7,.22,lowerGlowMat,382,1.35,-243,{castShadow:true});
const lowerGateCollider = lowerSignalHeard ? null : addCollider(382,-243,6,.22,lowerGate);
if (lowerSignalHeard) lowerGate.position.y = 3.1;
const lowerLamp=new THREE.PointLight(0x6b45c8,.85,9,2);
lowerLamp.position.set(382,2.35,-228);
scene.add(lowerLamp);
const lowerPulseLamp=new THREE.PointLight(0x7b5cff,lowerSignalHeard ? .9 : 0,8,2);
lowerPulseLamp.position.set(382,1.7,-240);
scene.add(lowerPulseLamp);

const sublevelReceiver = interactable(
  box(.7,1.3,.5,darkMat,382,1.1,-228),
  lowerSignalHeard ? 'SIGNAL / HEARD' : (sublevelEntered ? 'SIGNAL / BELOW' : 'SIGNAL / DESCEND'),
  lowerSignalHeard
    ? 'The lower receiver answers once. The gate ahead is carrying the same signal.'
    : (sublevelEntered
      ? 'The lower receiver is still transmitting. The active slice ends here, but the signal does not.'
      : 'The first sound below is not mechanical. Something is transmitting through the structure.')
);
sublevelReceiver.visible = sublevelEntered;
sublevelReceiver.userData.sublevelState = lowerSignalHeard ? 'heard' : (sublevelEntered ? 'entered' : 'locked');

// Next mission chain beyond the lower gate: EVERYBODY's building.
// Grounded ordinary life — stairwell sounds, a dead hallway breaker, the
// rooftop door. No characters/likenesses; the building itself is the cast.
box(7,.18,44,sublevelFloorMat,382,.02,-266,{castShadow:false});
const extLeftWall=box(.35,3,44,sublevelWallMat,378.3,1.5,-266);
const extRightWall=box(.35,3,44,sublevelWallMat,385.7,1.5,-266);
box(7,.22,44,sublevelWallMat,382,3.05,-266,{castShadow:false});
addCollider(378.3,-266,.35,44,extLeftWall);
addCollider(385.7,-266,.35,44,extRightWall);
const extEndWall=box(7,3,.35,sublevelWallMat,382,1.5,-288);
addCollider(382,-288,7,.35,extEndWall);
// Apartment doors along the hallway, one ajar with amber light.
const doorMat = new THREE.MeshStandardMaterial({ color:0x4a3a2c, roughness:.85 });
const ajarGlowMat = new THREE.MeshStandardMaterial({ color:0x8a5a28, emissive:0xc98a3d, emissiveIntensity:.9, roughness:.6 });
for (const [dx,dz] of [[378.6,-252],[385.4,-258],[378.6,-272],[385.4,-278]]) {
  box(.18,2.2,1.0,doorMat,dx,1.1,dz,{castShadow:false});
}
const stairwellDoor = interactable(
  box(.18,2.2,1.0,ajarGlowMat,385.4,1.1,-252,{castShadow:false}),
  missionProgress.stairwellHeard ? 'STAIRWELL / HEARD' : 'STAIRWELL / LISTEN',
  missionProgress.stairwellHeard
    ? 'The building keeps living behind every door. Everybody is somebody’s main character.'
    : 'Behind the doors: a kettle, a radio low, somebody laughing, somebody arguing about nothing. A whole building, awake.'
);
stairwellDoor.visible = lowerSignalHeard;
stairwellDoor.userData.missionState = missionProgress.stairwellHeard ? 'heard' : (lowerSignalHeard ? 'active' : 'locked');
const stairwellLight = new THREE.PointLight(0xc98a3d, missionProgress.stairwellHeard ? 1.1 : .5, 9, 2);
stairwellLight.position.set(384,1.8,-252); scene.add(stairwellLight);

const meterPanel = interactable(
  box(.9,1.4,.22,darkMat,378.8,1.3,-266,{castShadow:false}),
  missionProgress.meterRestored ? 'METER ROOM / LIT' : 'METER ROOM / BREAKER',
  missionProgress.meterRestored
    ? 'The hallway light holds. Somebody upstairs will notice and say nothing.'
    : 'One breaker is down. The hallway has been dark for everybody, not just you.'
);
meterPanel.visible = missionProgress.stairwellHeard;
meterPanel.userData.missionState = missionProgress.meterRestored ? 'restored' : (missionProgress.stairwellHeard ? 'active' : 'locked');
const hallwayLights = [];
for (const z of [-250,-262,-274,-284]) {
  const l = new THREE.PointLight(0xd9a05a, missionProgress.meterRestored ? 1.0 : 0, 11, 2);
  l.position.set(382,2.6,z); scene.add(l); hallwayLights.push(l);
  box(.5,.08,.5, missionProgress.meterRestored ? ajarGlowMat : darkMat, 382,2.9,z,{castShadow:false});
}
const rooftopDoor = interactable(
  box(1.4,2.4,.2,doorMat,382,1.2,-287.6,{castShadow:false}),
  missionProgress.rooftopOpen ? 'ROOFTOP / OPEN' : 'ROOFTOP / DOOR',
  missionProgress.rooftopOpen
    ? 'Cold air, the whole block below, everybody home. The slice is complete — for now.'
    : 'Stairs up. The door is heavy with winter, but it is not locked.'
);
rooftopDoor.visible = missionProgress.meterRestored;
rooftopDoor.userData.missionState = missionProgress.rooftopOpen ? 'open' : (missionProgress.meterRestored ? 'active' : 'locked');
const rooftopLight = new THREE.PointLight(0x6f86a8, missionProgress.rooftopOpen ? 1.4 : 0, 12, 2);
rooftopLight.position.set(382,2.2,-285); scene.add(rooftopLight);

function completeStairwell() {
  if (!lowerSignalHeard || stairwellDoor.userData.missionState !== 'active') return;
  stairwellDoor.userData.missionState = 'heard'; missionProgress.stairwellHeard = true;
  stairwellDoor.userData.interaction.title = 'STAIRWELL / HEARD';
  stairwellDoor.userData.interaction.text = 'The building keeps living behind every door. Everybody is somebody’s main character.';
  stairwellLight.intensity = 1.1; meterPanel.visible = true;
  meterPanel.userData.missionState = missionProgress.meterRestored ? 'restored' : 'active';
  saveMissionProgress(); updateWorldStatus();
}
function restoreMeter() {
  if (meterPanel.userData.missionState !== 'active') return;
  meterPanel.userData.missionState = 'restored'; missionProgress.meterRestored = true;
  meterPanel.userData.interaction.title = 'METER ROOM / LIT';
  meterPanel.userData.interaction.text = 'The breaker clicks. The hallway light comes back for everybody.';
  for (const l of hallwayLights) l.intensity = 1.0;
  rooftopDoor.visible = true;
  rooftopDoor.userData.missionState = missionProgress.rooftopOpen ? 'open' : 'active';
  saveMissionProgress(); updateWorldStatus();
}
function openRooftop() {
  if (rooftopDoor.userData.missionState !== 'active') return;
  rooftopDoor.userData.missionState = 'open'; missionProgress.rooftopOpen = true;
  rooftopDoor.userData.interaction.title = 'ROOFTOP / OPEN';
  rooftopDoor.userData.interaction.text = 'Cold air, the whole block below, everybody home. The slice is complete — for now.';
  rooftopDoor.position.y += 2.2; rooftopLight.intensity = 1.4;
  saveMissionProgress(); updateWorldStatus();
}

const powerAccess = interactable(
  box(1.4,2.3,.16,darkMat,382,1.15,-204),
  accessOpen ? 'ACCESS / OPEN' : (powerRestored ? 'ACCESS / POWERED' : 'ACCESS / LOCKED'),
  accessOpen
    ? 'The entrance is already open. Whatever is inside belongs to the next layer.'
    : powerRestored
      ? 'Power has reached the structure. The entrance is no longer dead.'
    : 'The entrance has no power. Nothing responds.'
);
powerAccess.visible = powerRestored;
powerAccess.userData.accessState = accessOpen ? 'open' : (powerRestored ? 'active' : 'locked');
if (accessOpen) powerAccess.position.y += 2.6;
const powerAccessCollider = { minX:381.3, maxX:382.7, minZ:-204.08, maxZ:-203.92 }; 
if (!accessOpen && powerRestored) colliders.push(powerAccessCollider);

const powerAccessLight = new THREE.PointLight(0x7b5cff, powerRestored ? 1.2 : 0, 6, 2);
powerAccessLight.position.set(382,2.35,-203.7);
scene.add(powerAccessLight);

function activatePowerAccess() {
  if (!powerRestored || powerAccess.userData.accessState !== 'active') return;
  powerAccess.userData.accessState = 'open';
  accessOpen = true;
  powerAccess.position.y += 2.6;
  const index = colliders.indexOf(powerAccessCollider);
  if (index >= 0) colliders.splice(index, 1);
  powerAccess.userData.interaction.title = 'ACCESS / OPEN';
  powerAccess.userData.interaction.text = 'The powered entrance releases with a low mechanical click. Whatever is inside belongs to the next layer.';
  powerAccessLight.intensity = 2;
  chamberLight.intensity = 1.4;
  chamberReceiver.visible = true;
  try { localStorage.setItem(accessStorageKey, 'open'); } catch {}
  updateWorldStatus();
}

function completeChamber() {
  if (!accessOpen || chamberReceiver.userData.chamberState !== 'active') return;
  chamberReceiver.userData.chamberState = 'heard';
  chamberHeard = true;
  chamberReceiver.userData.interaction.title = 'RECEIVER / QUIET';
  chamberReceiver.userData.interaction.text = 'The chamber has gone quiet. The signal has moved deeper into Montréal.';
  chamberLight.intensity = .55;
  descentHatch.visible = true;
  try { localStorage.setItem(chamberStorageKey, 'heard'); } catch {}
  updateWorldStatus();
}

function enterSublevel() {
  if (!descentOpen || sublevelEntered) return;
  sublevelEntered = true;
  sublevelReceiver.visible = true;
  sublevelReceiver.userData.sublevelState = 'entered';
  sublevelReceiver.userData.interaction.title = 'SIGNAL / BELOW';
  sublevelReceiver.userData.interaction.text = 'The lower receiver is still transmitting. The active slice ends here, but the signal does not.';
  sublevelLight.intensity = .9;
  player.position.set(382,0,-218);
  try { localStorage.setItem(sublevelStorageKey, 'entered'); } catch {}
  updateWorldStatus();
}

function completeSublevelSignal() {
  if (!sublevelEntered || sublevelReceiver.userData.sublevelState === 'heard') return;
  sublevelReceiver.userData.sublevelState = 'heard';
  sublevelReceiver.userData.interaction.title = 'SIGNAL / HEARD';
  sublevelReceiver.userData.interaction.text = 'The lower receiver answers once. The gate ahead is carrying the same signal.';
  lowerPulseLamp.intensity = .9;
  lowerSignalHeard = true;
  lowerGate.userData = { ...(lowerGate.userData || {}), powered: true };
  try { localStorage.setItem(lowerSignalStorageKey, 'heard'); } catch {}
  // colliders holds bounds objects, not meshes: remove the exact entry
  // addCollider returned, or the raised gate stays invisibly solid.
  if (lowerGateCollider) removeCollider(colliders, lowerGateCollider);
  lowerGate.position.y = 3.1;
  stairwellDoor.visible = true;
  if (stairwellDoor.userData.missionState === 'locked') stairwellDoor.userData.missionState = 'active';
  updateWorldStatus();
}

function openDescent() {
  if (!chamberHeard || descentHatch.userData.descentState !== 'active') return;
  descentHatch.userData.descentState = 'open';
  descentHatch.userData.interaction.title = 'DESCENT / OPEN';
  descentHatch.userData.interaction.text = 'The hatch is open. The signal continues below the active slice.';
  descentOpen = true;
  const index = colliders.indexOf(descentCollider);
  if (index >= 0) colliders.splice(index, 1);
  descentHatch.position.y -= .22;
  enterSublevel();
  try { localStorage.setItem(descentStorageKey, 'open'); } catch {}
  updateWorldStatus();
}

function updateWorldStatus() {
  if (worldStatus) {
    const count = discoveryState.found.size;
    const stage = sublevelReceiver?.userData.sublevelState === 'heard'
      ? 'SIGNAL ANSWERED'
      : sublevelEntered
      ? 'SIGNAL BELOW'
      : descentHatch?.userData.descentState === 'open'
      ? 'DESCENT OPEN'
      : chamberReceiver?.userData.chamberState === 'heard'
      ? 'SIGNAL MOVED DEEPER'
      : powerAccess?.userData.accessState === 'open'
      ? 'ACCESS OPEN'
      : powerRestored
      ? 'POWER RESTORED'
      : trailReached
        ? 'SIGNAL TRAIL COMPLETE'
      : fragmentFound
        ? 'FRAGMENT FOUND'
        : doorOpen
        ? 'PATH OPEN'
      : encounterComplete
        ? 'ENCOUNTER COMPLETE'
        : transmissionComplete
        ? 'TRANSMISSION COMPLETE · ENCOUNTER ACTIVE'
        : count === discoveryState.total
          ? 'ROUTE OPEN'
          : 'WORLD STATE ACTIVE';
    worldStatus.textContent = 'SIGNALS ' + count + ' / ' + discoveryState.total + ' · ' + stage;
  }
  const missionState = {
    signalsFound: discoveryState.found.size, signalsTotal: discoveryState.total,
    route: routeDestination?.userData.routeState === 'reached',
    transmission: transmissionComplete, encounter: encounterComplete, door: doorOpen,
    fragment: fragmentFound, trail: trailReached, power: powerRestored,
    access: accessOpen, chamber: chamberHeard, sublevel: sublevelEntered,
    lowerSignal: lowerSignalHeard, ...missionProgress
  };
  const objective = currentObjective(missionState);
  const progress = missionProgressCount(missionState);
  const objectiveDetailText = objective.detail + ' · ' + progress.done + '/' + progress.total;
  if (objectiveTitle && valueChanged(updateWorldStatus.objectiveTitle, objective.title)) {
    updateWorldStatus.objectiveTitle = objective.title;
    objectiveTitle.textContent = objective.title;
  }
  if (objectiveDetail && valueChanged(updateWorldStatus.objectiveDetail, objectiveDetailText)) {
    updateWorldStatus.objectiveDetail = objectiveDetailText;
    objectiveDetail.textContent = objectiveDetailText;
  }
  if (objectiveHud) objectiveHud.classList.toggle('complete', objective.complete);
  if (worldStatus) worldStatus.textContent += ' · OBJECTIVE: ' + objective.title;
}

function discoverSignal(id) {
  discoveryState.found.add(id);
  try {
    localStorage.setItem(discoveryStorageKey, JSON.stringify([...discoveryState.found]));
  } catch {}
  updateWorldStatus();
  if (discoveryState.found.size === discoveryState.total) {
    routeMarker.visible = true;
    routeMarker.userData.interaction.text = 'Three receivers are answering each other. The route is no longer dormant.';
    routeDestination.visible = true;
  }
}

function reachRouteDestination() {
  if (routeDestination.userData.routeState === 'reached') return;
  routeDestination.userData.routeState = 'reached';
  routeDestination.userData.interaction.title = 'OBJECTIVE / COMPLETE';
  routeDestination.userData.interaction.text = 'The signal reaches the edge of the active slice. Something beyond it is answering back.';
  nextTransmission.visible = true;
  try {
    localStorage.setItem(routeStorageKey, 'reached');
  } catch {}
}

const signalNorth = interactable(
  box(.35,1.1,.35,darkMat,-42,.55,15),
  'SIGNAL / NORTH',
  'A small receiver fixed to the edge of the street. It has power, but no readable message.'
);
signalNorth.userData.signalId = 'north';

const signalEast = interactable(
  box(.35,1.1,.35,darkMat,74,.55,-18),
  'SIGNAL / EAST',
  'A second receiver. The indicator is still warm. Whatever passed through here was recent.'
);
signalEast.userData.signalId = 'east';

const signalRail = interactable(
  box(.35,1.1,.35,darkMat,166,.55,-103),
  'SIGNAL / RAIL',
  'A receiver near the railway corridor. The casing is marked, but the marking is not a name.'
);
signalRail.userData.signalId = 'rail';

const routeMarker = interactable(
  box(.42,1.35,.42,glassMat,0,.68,0),
  'ROUTE / OPEN',
  'The three signals converge here. The route is dormant until all three are found.'
);
routeMarker.visible = discoveryState.found.size === discoveryState.total;
routeMarker.userData.route = true;
if (routeMarker.visible) {
  routeMarker.userData.interaction.text = 'Three receivers are answering each other. The route is no longer dormant.';
}

const routeDestination = interactable(
  box(.5,1.5,.5,glassMat,205,.75,-126),
  savedRoute ? 'OBJECTIVE / COMPLETE' : 'OBJECTIVE / FOLLOW THE SIGNAL',
  savedRoute
    ? 'The signal reaches the edge of the active slice. Something beyond it is answering back.'
    : 'The route has opened. Follow the railway corridor toward the next transmission.'
);
routeDestination.userData.routeState = savedRoute ? 'reached' : 'open';
routeDestination.visible = discoveryState.found.size === discoveryState.total;
if (routeDestination.userData.routeState === 'reached') {
  routeDestination.userData.interaction.text = 'The signal reaches the edge of the active slice. Something beyond it is answering back.';
}

const nextTransmission = interactable(
  box(.38,1.2,.38,darkMat,235,.6,-145),
  'TRANSMISSION / RETURN',
  'A second receiver is waiting beyond the first route marker. The signal is weaker here.'
);
nextTransmission.visible = savedRoute;
nextTransmission.userData.routeState = savedTransmission ? 'complete' : (savedRoute ? 'active' : 'locked');
if (savedTransmission) {
  nextTransmission.userData.interaction.title = 'TRANSMISSION / COMPLETE';
  nextTransmission.userData.interaction.text = 'The second receiver goes quiet. The next signal is no longer local.';
}

function completeTransmission() {
  if (nextTransmission.userData.routeState !== 'active') return;
  nextTransmission.userData.routeState = 'complete';
  nextTransmission.userData.interaction.title = 'TRANSMISSION / COMPLETE';
  nextTransmission.userData.interaction.text = 'The second receiver goes quiet. The next signal is no longer local.';
  transmissionComplete = true;
  encounterSite.visible = true;
  encounterSite.userData.encounterState = encounterComplete ? 'complete' : 'active';
  encounterBeacon.visible = true;
  try {
    localStorage.setItem(transmissionStorageKey, 'complete');
  } catch {}
  updateWorldStatus();
}

const encounterSite = interactable(
  box(.48,1.55,.48,glassMat,270,.78,-164),
  savedEncounter ? 'ENCOUNTER / COMPLETE' : 'ENCOUNTER / LISTEN',
  savedEncounter
    ? 'The receiver is silent now. Whatever was listening has moved beyond this slice.'
    : 'A third receiver stands beyond the transmission. No message plays until you stay with it.'
);
encounterSite.visible = transmissionComplete;
encounterSite.userData.encounterState = savedEncounter ? 'complete' : (transmissionComplete ? 'active' : 'locked');

const encounterBeaconMat = new THREE.MeshStandardMaterial({
  color: 0x33404a,
  roughness: .28,
  metalness: .35,
  emissive: 0x21113d,
  emissiveIntensity: .35
});
const encounterBeacon = new THREE.Group();
const beaconCore = new THREE.Mesh(new THREE.CylinderGeometry(.11,.16,.72,10), encounterBeaconMat);
beaconCore.position.y = .52;
encounterBeacon.add(beaconCore);
const beaconRing = new THREE.Mesh(new THREE.TorusGeometry(.55,.025,6,24), encounterBeaconMat);
beaconRing.rotation.x = Math.PI / 2;
beaconRing.position.y = .12;
encounterBeacon.add(beaconRing);
const beaconLight = new THREE.PointLight(0x7b5cff, .65, 7, 2);
beaconLight.position.y = .8;
encounterBeacon.add(beaconLight);
encounterBeacon.position.copy(encounterSite.position);
encounterBeacon.visible = transmissionComplete;
scene.add(encounterBeacon);

function completeEncounter() {
  if (encounterSite.userData.encounterState !== 'active') return;
  encounterSite.userData.encounterState = 'complete';
  encounterSite.userData.interaction.title = 'ENCOUNTER / COMPLETE';
  encounterSite.userData.interaction.text = 'The receiver is silent now. Whatever was listening has moved beyond this slice.';
  encounterComplete = true;
  encounterDoor.visible = true;
  encounterDoor.userData.doorState = doorOpen ? 'open' : 'active';
  try {
    localStorage.setItem(encounterStorageKey, 'complete');
  } catch {}
  updateWorldStatus();
}

const encounterDoor = interactable(
  box(2.8,2.6,.22,darkMat,292,1.3,-164),
  savedDoor ? 'PATH / OPEN' : 'PATH / UNLOCKED',
  savedDoor
    ? 'The barrier has moved. The route continues beyond the receiver.'
    : 'The receiver released the lock. The barrier is physical; the route is not.'
);
encounterDoor.visible = encounterComplete;
encounterDoor.userData.doorState = savedDoor ? 'open' : (encounterComplete ? 'active' : 'locked');
const encounterDoorCollider = { minX:290.6, maxX:293.4, minZ:-164.2, maxZ:-163.8 };
if (!doorOpen) colliders.push(encounterDoorCollider);

function openEncounterDoor() {
  if (encounterDoor.userData.doorState !== 'active') return;
  encounterDoor.userData.doorState = 'open';
  encounterDoor.userData.interaction.title = 'PATH / OPEN';
  encounterDoor.userData.interaction.text = 'The barrier has moved. The route continues beyond the receiver.';
  doorOpen = true;
  encounterDoor.position.x += 3.2;
  signalFragment.visible = true;
  signalFragment.userData.fragmentState = fragmentFound ? 'found' : 'active';
  const index = colliders.indexOf(encounterDoorCollider);
  if (index >= 0) colliders.splice(index, 1);
  try {
    localStorage.setItem(doorStorageKey, 'open');
  } catch {}
  updateWorldStatus();
}

const signalFragment = interactable(
  box(.28,.52,.28,glassMat,306,.42,-164),
  savedFragment ? 'FRAGMENT / FOUND' : 'FRAGMENT / LISTEN',
  savedFragment
    ? 'The fragment is quiet now. Its signal has already been carried forward.'
    : 'A small physical fragment sits beyond the opened path. Stay close enough to hear the next transmission.'
);
signalFragment.visible = doorOpen;
signalFragment.userData.fragmentState = savedFragment ? 'found' : (doorOpen ? 'active' : 'locked');

function findSignalFragment() {
  if (signalFragment.userData.fragmentState !== 'active') return;
  signalFragment.userData.fragmentState = 'found';
  signalFragment.userData.interaction.title = 'FRAGMENT / FOUND';
  signalFragment.userData.interaction.text = 'The fragment is quiet now. Its signal has already been carried forward.';
  fragmentFound = true;
  try {
    localStorage.setItem(fragmentStorageKey, 'found');
  } catch {}
  signalTrail.visible = true;
  signalTerminal.visible = true;
  signalTerminal.userData.trailState = trailReached ? 'reached' : 'active';
  try {
    localStorage.setItem(fragmentStorageKey, 'found');
  } catch {}
  updateWorldStatus();
}

const signalTrail = new THREE.Group();
const trailMat = new THREE.MeshStandardMaterial({
  color: 0x26303a,
  roughness: .3,
  metalness: .4,
  emissive: 0x28145a,
  emissiveIntensity: .35
});
for (const [x,z] of [[318,-169],[330,-176],[342,-182],[354,-188]]) {
  const node = new THREE.Mesh(new THREE.TorusGeometry(.28,.025,6,18), trailMat);
  node.rotation.x = Math.PI / 2;
  node.position.set(x,.08,z);
  signalTrail.add(node);
}
signalTrail.visible = trailReached || fragmentFound;
scene.add(signalTrail);

const signalTerminal = interactable(
  box(.36,.72,.36,glassMat,354,.42,-188),
  savedTrail ? 'TRAIL / COMPLETE' : 'TRAIL / FOLLOW',
  savedTrail
    ? 'The last receiver has gone quiet. The signal continues beyond this slice.'
    : 'The fragment leaves a physical trail. Follow the receivers to the last point in this slice.'
);
signalTerminal.visible = savedTrail || fragmentFound;
signalTerminal.userData.trailState = savedTrail ? 'reached' : (fragmentFound ? 'active' : 'locked');

function reachSignalTrail() {
  if (signalTerminal.userData.trailState !== 'active') return;
  signalTerminal.userData.trailState = 'reached';
  signalTerminal.userData.interaction.title = 'TRAIL / COMPLETE';
  signalTerminal.userData.interaction.text = 'The last receiver has gone quiet. The signal continues beyond this slice.';
  trailReached = true;
  powerRestored = true;
  try {
    localStorage.setItem(trailStorageKey, 'reached');
    localStorage.setItem(powerStorageKey, 'restored');
  } catch {}
  for (const source of streetLights) source.restored = true;
  warm.intensity = 24;
  for (const window of livingWindows) window.material = windowWarmMat;
  for (const light of livingWindowLights) light.intensity *= 1.25;
  powerAccess.visible = true;
  powerAccess.userData.accessState = 'active';
  powerAccess.userData.interaction.title = accessOpen ? 'ACCESS / OPEN' : 'ACCESS / POWERED';
  powerAccess.userData.accessState = accessOpen ? 'open' : 'active';
  powerAccessLight.intensity = accessOpen ? 2 : 1.2;
  updateWorldStatus();
}

updateWorldStatus();

// Verified frontage-derived massing from Ville de Montréal compilation sheet 31H12-010-0530.
// The footprints are traced from the official 1:1000 building outlines; height remains visual massing,
// not a claim about municipal storey/height attributes. The current slice starts with the closest
// verified frontage ring around the park while the remaining sheet footprints are reconciled.
const VERIFIED_FRONTAGE = [];

// Exact source-derived building polygons. Coordinates are quantized to 0.1m and delta-compressed.
const SOURCE_BUILDING_GEOMETRY = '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';
function decodeBase64Bytes(value) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = value.replace(/[^A-Za-z0-9+/]/g, '');
  const out=[];
  let buffer=0,bits=0;
  for(const ch of clean){ buffer=(buffer<<6)|chars.indexOf(ch); bits+=6; if(bits>=8){bits-=8;out.push((buffer>>bits)&255);} }
  return new Uint8Array(out);
}
async function loadSourceBuildingGeometry() {
  try {
    const bytes=decodeBase64Bytes(SOURCE_BUILDING_GEOMETRY);
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const pairs=JSON.parse(await new Response(stream).text());
    let loaded=0;
    for(const [drawing,origin,deltas] of pairs){
      let x=origin[0], z=origin[1];
      const points=deltas.map(([dx,dz])=>{x+=dx;z+=dz;return [x/10,z/10];});
      if(points.length<4) continue;
      let area=0;
      for(let i=0;i<points.length;i++){const [ax,az]=points[i], [bx,bz]=points[(i+1)%points.length];area+=ax*bz-bx*az;}
      area=Math.abs(area)/2;
      const h=THREE.MathUtils.clamp(5.8+Math.sqrt(area)*.12,6.2,10.5);
      footprintBuilding(points,h,brickMat);
      loaded++;
    }
    // A small number of real facade windows receive physical warm spill.
    // This keeps winter streets cold overall while giving inhabited buildings a human glow.
    const maxWindowLights = mobileViewport ? 4 : 10;
    for (let i = 0; i < livingWindows.length && livingWindowLights.length < maxWindowLights; i++) {
      const window = livingWindows[i];
      if (i % 5 !== 0) continue;
      const light = new THREE.PointLight(0xffb56a, mobileViewport ? 0.32 : 0.42, 7.5, 2);
      light.position.set(window.position.x, window.position.y, window.position.z + 0.45);
      light.castShadow = false;
      scene.add(light);
      livingWindowLights.push(light);
    }
    window.__emptyhellLivingWindowLights = livingWindowLights.length;
    window.__emptyhellBuildingsLoaded = loaded;
    worldReady = loaded === 128;
    window.__emptyhellWorldReady = worldReady;
    if (!worldReady) return;
    // World readiness is the gate for mobile controls; modal state remains authoritative.
    syncTouchControls();
    console.info('Source-aligned building polygons loaded:',loaded);
  } catch(error) {
    window.__emptyhellBuildingsLoaded = 0;
    worldReady = true;
    window.__emptyhellWorldReady = true;
    console.warn('Source building geometry failed to load:',error);
  }
}
loadSourceBuildingGeometry();

// Development boundary only: a visible low snow berm marks the current loaded slice.
// It is not claimed as a real municipal boundary.
function sliceEdge(x,z,w,d) {
  const edge=box(w,.28,d,snowMat,x,.14,z,{castShadow:false});
  addCollider(x,z,w,d,edge);
}
sliceEdge((WORLD.minX+WORLD.maxX)/2,WORLD.minZ, WORLD.maxX-WORLD.minX,.8);
sliceEdge((WORLD.minX+WORLD.maxX)/2,WORLD.maxZ, WORLD.maxX-WORLD.minX,.8);
sliceEdge(WORLD.minX,(WORLD.minZ+WORLD.maxZ)/2,.8,WORLD.maxZ-WORLD.minZ);
sliceEdge(WORLD.maxX,(WORLD.minZ+WORLD.maxZ)/2,.8,WORLD.maxZ-WORLD.minZ);

// Railway geometry is authoritative data; no guessed crossing or railway camera clamp is used.

// Winter surface details: road-edge snow follows the verified street segments.
function snowBank(x,z,w,d,h=.32) {
  const bank = box(w,h,d,snowMat,x,h/2,z,{castShadow:false});
  // Deterministic micro-variation: visual noise must not change between QA runs.
  const seed = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  bank.rotation.y = (seed - Math.floor(seed) - .5) * .08;
}
for (const road of VERIFIED_ROADS) {
  const a=road[1], b=road[2];
  const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
  if (len < 8) continue;
  const angle=Math.atan2(dx,dz);
  const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2;
  const nx=Math.cos(angle), nz=-Math.sin(angle);
  snowBank(x+nx*5.2,z+nz*5.2,0.65,len,0.24);
  snowBank(x-nx*5.2,z-nz*5.2,0.65,len,0.24);
}
const tireMat = new THREE.MeshStandardMaterial({ color:0x303336, roughness:1 });
for (const road of VERIFIED_ROADS.slice(0,14)) {
  const a=road[1],b=road[2],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
  if(len<10) continue;
  const angle=Math.atan2(dx,dz);
  const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;
  for(const offset of [-1.35,1.35]) {
    const nx=Math.cos(angle),nz=-Math.sin(angle);
    const g=box(.22,.012,len,tireMat,x+nx*offset,.105,z+nz*offset,{castShadow:false});
    g.rotation.y=angle;
  }
}

// Utility infrastructure: restrained poles and overhead lines make the verified streets read as lived-in space.
const utilityMat = new THREE.MeshStandardMaterial({ color:0x2b2d30, roughness:.82, metalness:.15 });
function utilityPole(x,z) {
  box(.18,7.5,.18,utilityMat,x,3.75,z);
  box(2.4,.12,.12,utilityMat,x,7.0,z);
  box(2.1,.035,.035,darkMat,x,7.0,z-.04,{castShadow:false});
}
for (const p of [[-34,30],[22,45],[65,-5],[112,-52],[165,-105],[250,60],[-65,75]]) utilityPole(p[0],p[1]);

// Connected street infrastructure: restrained overhead lines and signposts.
// Visual-only; no traversal or authoritative geometry is changed.
const wireMat = new THREE.LineBasicMaterial({ color:0x171b1f, transparent:true, opacity:.72 });
const signMat = new THREE.MeshStandardMaterial({ color:0x59636a, roughness:.7, metalness:.32 });
function utilityLine(a,b,y=7.0){
  const curve=new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(a[0],y,a[1]),
    new THREE.Vector3((a[0]+b[0])/2,y-.55,(a[1]+b[1])/2),
    new THREE.Vector3(b[0],y,b[1])
  );
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(12)),wireMat);
  line.frustumCulled=true;
  scene.add(line);
}
const polePairs=[
  [[-34,30],[22,45]], [[22,45],[65,-5]], [[65,-5],[112,-52]],
  [[112,-52],[165,-105]], [[165,-105],[250,60]], [[-65,75],[-34,30]]
];
for(const pair of polePairs) utilityLine(pair[0],pair[1]);

function streetSign(x,z,rotation=0){
  const post=box(.055,2.7,.055,signMat,x,1.35,z,{castShadow:false});
  const panel=box(.08,.62,.18,signMat,x,2.45,z,{castShadow:false});
  panel.rotation.y=rotation;
  return post;
}
for(const p of [[-18,31],[39,20],[92,-31],[148,-83],[205,-42]]) streetSign(p[0],p[1],Math.PI/2);


// Low service structures remain sparse placeholders until parcel footprints are imported.
function lowGarage(x,z,w=6,d=5) {
  const g=box(w,2.4,d,concreteMat,x,1.2,z);
  addCollider(x,z,w,d,g);
  box(w*.72,1.7,.08,darkMat,x,1.0,z-d/2-.05,{castShadow:false});
}
lowGarage(-58,36);
lowGarage(52,54);
lowGarage(104,-36);
lowGarage(190,-118);


// Lived-in street layer: sparse parked vehicles sit beside verified roads.
// These are visual world props only; they do not alter the authoritative street geometry.
const carBodyMat = new THREE.MeshStandardMaterial({ color:0x24272b, roughness:.72, metalness:.28 });
const carGlassMat = new THREE.MeshStandardMaterial({ color:0x18232a, roughness:.24, metalness:.32 });
const carLampMat = new THREE.MeshBasicMaterial({ color:0xffd5a1 });
function parkedCar(x,z,rotation=0,scale=1) {
  // Low-poly vehicle silhouette with enough secondary forms to read as a real parked car.

  const root = new THREE.Group();
  root.position.set(x,.22,z);
  root.rotation.y = rotation;
  root.scale.setScalar(scale);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8,.55,4.1),carBodyMat);
  body.position.y=.48;
  body.castShadow=true;
  root.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48,.5,2.0),carGlassMat);
  cabin.position.set(0,.86,-.05);
  cabin.castShadow=true;
  root.add(cabin);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.66,.16,1.0),carBodyMat);
  hood.position.set(0,.72,1.28);
  hood.castShadow=true;
  root.add(hood);
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.66,.14,.72),carBodyMat);
  trunk.position.set(0,.70,-1.43);
  trunk.castShadow=true;
  root.add(trunk);
  const wheelMat = new THREE.MeshStandardMaterial({ color:0x111315, roughness:.92, metalness:.05 });
  const wheelHubMat = new THREE.MeshStandardMaterial({ color:0x555a5d, roughness:.55, metalness:.55 });
  for (const side of [-1,1]) {
    for (const zOff of [-1.35,1.35]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.34,.34,.12,12),wheelMat);
      wheel.rotation.z=Math.PI/2;
      wheel.position.set(side*.93,.34,zOff);
      wheel.castShadow=true;
      root.add(wheel);
      if (!mobileViewport) {
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(.11,.11,.125,10),wheelHubMat);
        hub.rotation.z=Math.PI/2;
        hub.position.set(side*.996,.34,zOff);
        root.add(hub);
      }
    }
  }
  if (!mobileViewport) {
    const mirrorMat = new THREE.MeshStandardMaterial({ color:0x20272b, roughness:.32, metalness:.22 });
    for (const side of [-1,1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(.12,.09,.18),mirrorMat);
      mirror.position.set(side*.82,.79,.78);
      root.add(mirror);
    }
  }
  for (const side of [-1,1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(.34,.16,.06),carLampMat);
    lamp.position.set(side*.52,.53,-2.06);
    root.add(lamp);
  }
  scene.add(root);
}
parkedCar(-24.5,5.2,Math.atan2(-0.9,1),.95);
parkedCar(54.5,-15.5,Math.atan2(0.7,1),1.0);
parkedCar(101,-47,Math.atan2(0.55,1),.9);
parkedCar(173,-109,Math.atan2(0.55,1),.95);
parkedCar(292,72,Math.atan2(0.38,1),.9);

// Street-level fixtures add restrained human-scale clutter without touching
// verified roads, building footprints, collision, or progression.
const streetFixtureMat = new THREE.MeshStandardMaterial({ color:0x303538, roughness:.88, metalness:.12 });
const utilityBoxMat = new THREE.MeshStandardMaterial({ color:0x4b5051, roughness:.84, metalness:.18 });
function streetFixture(x,z,kind='bollard',rotation=0){
  if (mobileViewport && kind === 'bin') return;
  if (kind === 'bin') {
    const body=box(.48,.82,.48,streetFixtureMat,x,.41,z,{castShadow:false});
    body.rotation.y=rotation;
    const lid=box(.52,.08,.52,utilityBoxMat,x,.86,z,{castShadow:false});
    lid.rotation.y=rotation;
  } else if (kind === 'box') {
    box(.42,.72,.24,utilityBoxMat,x,.36,z,{castShadow:false});
  } else {
    box(.12,.72,.12,streetFixtureMat,x,.36,z,{castShadow:false});
  }
}
for (const p of [[-20,18,'bin',.1],[44,28,'box',0],[87,-21,'bollard',0],[141,-70,'bin',-.12],[216,-35,'box',0]]) {
  streetFixture(p[0],p[1],p[2],p[3]);
}

// Streetlights are placed near the verified road network rather than on the old axis-aligned grid.
for (const p of [[-34,30],[22,45],[65,-5],[112,-52],[165,-105],[250,60]]) lamp(p[0],p[1]);

// Player character: fully 3D in-world body; no 2D gameplay avatar.
const keys = new Set();
function createPlayerCharacter() {
  const root = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({color:0x111418,roughness:.9,metalness:.02});
  const coatTrim = new THREE.MeshStandardMaterial({color:0x242a2f,roughness:.72,metalness:.08});
  const skinMat = new THREE.MeshStandardMaterial({color:0x6d5548,roughness:.88});
  const skinDark = new THREE.MeshStandardMaterial({color:0x4d3932,roughness:.92});
  const shoeMat = new THREE.MeshStandardMaterial({color:0x08090a,roughness:.72,metalness:.12});
  const metalMat = new THREE.MeshStandardMaterial({color:0x343a3e,roughness:.58,metalness:.5});
  const mesh=(g,mat,pos)=>{const m=new THREE.Mesh(g,mat);m.position.set(...pos);m.castShadow=true;m.receiveShadow=true;root.add(m);return m;};
  const torso=mesh(new THREE.CapsuleGeometry(.34,.58,6,12),coatMat,[0,1.13,0]);
  const chest=mesh(new THREE.BoxGeometry(.48,.28,.12),coatTrim,[0,1.32,-.27]);
  chest.rotation.x=-.08;
  const neck=mesh(new THREE.CylinderGeometry(.115,.13,.14,10),skinDark,[0,1.58,0]);
  const head=mesh(new THREE.SphereGeometry(.245,20,14),skinMat,[0,1.78,0]);
  const hood=mesh(new THREE.TorusGeometry(.275,.052,10,20),coatTrim,[0,1.79,.005]);
  hood.rotation.x=Math.PI/2;
  const hoodTop=mesh(new THREE.SphereGeometry(.285,16,8,0,Math.PI*2,0,Math.PI*.48),coatMat,[0,1.79,0]);
  hoodTop.scale.set(1.02,.72,1.02);
  const face=mesh(new THREE.BoxGeometry(.22,.13,.035),skinMat,[0,1.73,-.235]);
  const nose=mesh(new THREE.ConeGeometry(.035,.075,6),skinDark,[0,1.73,-.27]);
  nose.rotation.x=-Math.PI/2;
  for(const side of [-1,1]){
    const shoulder=mesh(new THREE.SphereGeometry(.13,10,8),coatTrim,[side*.37,1.36,0]);
    const arm=mesh(new THREE.CapsuleGeometry(.095,.46,5,10),coatMat,[side*.42,1.12,0]);
    arm.rotation.z=side*.1;
    const cuff=mesh(new THREE.CylinderGeometry(.10,.095,.09,10),metalMat,[side*.43,.86,0]);
    const leg=mesh(new THREE.CapsuleGeometry(.11,.5,5,10),coatMat,[side*.14,.55,0]);
    const knee=mesh(new THREE.BoxGeometry(.20,.13,.10),coatTrim,[side*.14,.48,-.13]);
    const shoe=mesh(new THREE.BoxGeometry(.23,.13,.46),shoeMat,[side*.14,.22,-.10]);
    shoe.rotation.y=-.04;
  }
  const hoodString=mesh(new THREE.CylinderGeometry(.018,.018,.30,6),metalMat,[0,1.48,-.28]);
  hoodString.rotation.z=.22;
  return root;
}
const { mobileViewportControls, coarsePointer, controlsEnabled } = inputCapabilities;
const touchAxes = { x: 0, z: 0 };
let touchLookId = null;
let touchStickId = null;
let touchLookX = 0;
let touchLookY = 0;

addEventListener('keydown', event => {
  keys.add(event.code);
  if (event.code === 'KeyN' && !event.repeat) { soundscape.toggleMute(); syncAudioControls(); soundscape.ui('tick'); }
  if (event.code === 'Escape') {
    // Modal priority: close the active world layer before touching the pause state.
    if (!mapOverlay.classList.contains('hidden')) {
      toggleMap(false);
      return;
    }
    if (!interactionPanel.classList.contains('hidden')) {
      interactionPanel.classList.add('hidden');
      soundscape.setDucked(pauseOpen || mapOpen);
      soundscape.ui('close');
      if (!pauseOpen) lockGame();
      return;
    }
    togglePause(!pauseOpen);
    return;
  }
});

addEventListener('keyup', event => keys.delete(event.code));
addEventListener('blur', () => keys.clear());

const player = createPlayerCharacter();
scene.add(player);

// Spawn near the Saint-Roch / Stuart / park area.
// Spawn at the Saint-Roch-facing edge of the park, not inside the park geometry.
player.position.set(sublevelEntered ? 382 : 15, 0, sublevelEntered ? -218 : 20);

const testPosition = new THREE.Vector3();

function collidesAt(x, z) {
  for (const c of colliders) {
    const closestX = THREE.MathUtils.clamp(x, c.minX, c.maxX);
    const closestZ = THREE.MathUtils.clamp(z, c.minZ, c.maxZ);
    const dx = x - closestX;
    const dz = z - closestZ;
    if (dx * dx + dz * dz < playerRadius * playerRadius) return true;
  }
  for (const c of polygonColliders) {
    if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
    if (pointInPolygon(x, z, c.points)) return true;
    for (let i=0; i<c.points.length; i++) {
      const a=c.points[i], b=c.points[(i+1)%c.points.length];
      if (pointSegmentDistanceSq(x,z,a[0],a[1],b[0],b[1]) < playerRadius*playerRadius) return true;
    }
  }
  return false;
}

function tryMove(dx, dz) {
  testPosition.set(player.position.x + dx, player.position.y, player.position.z);
  if (!collidesAt(testPosition.x, testPosition.z)) player.position.x = testPosition.x;
  testPosition.set(player.position.x, player.position.y, player.position.z + dz);
  if (!collidesAt(testPosition.x, testPosition.z)) player.position.z = testPosition.z;
}

let yaw = 0;
let pitch = 0.05;
let locked = false;
const pause = document.querySelector('#pause');
const resume = document.querySelector('#resume');
let pauseOpen = false;

const mobileControls = document.querySelector('#mobile-controls');
let touchControlsVisible = null;
function setTouchControlsVisible(visible) {
  if (!mobileControls || !controlsEnabled) return;
  if (!valueChanged(touchControlsVisible, visible)) return;
  touchControlsVisible = visible;
  mobileControls.style.display = visible ? 'block' : 'none';
  mobileControls.style.visibility = visible ? 'visible' : 'hidden';
  mobileControls.style.opacity = visible ? '1' : '0';
  mobileControls.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

function syncTouchControls() {
  if (!controlsEnabled) return;
  // Interaction is a gameplay modal, not a movement lock. Keep the touch
  // controls available so the player can dismiss/continue without losing input.
  setTouchControlsVisible(worldReady && !pauseOpen && !mapOpen);
}
function togglePause(open) {
  pauseOpen = open;
  soundscape.setDucked(open || mapOpen || !interactionPanel.classList.contains('hidden'));
  soundscape.ui(open ? 'open' : 'close');
  pause.classList.toggle('hidden', !open);
  syncTouchControls();
  if (open && document.pointerLockElement) document.exitPointerLock();
  if (open) resume.focus();
  else renderer.domElement.focus?.();
}

// Keep Tab inside whichever modal is open; Escape handling already exists.
addEventListener('keydown', event => {
  if (event.code !== 'Tab') return;
  const open = [pause, interactionPanel, mapOverlay].find(el => el && !el.classList.contains('hidden'));
  if (!open) return;
  const focusables = [...open.querySelectorAll('button:not([disabled]), input:not([disabled])')];
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});

function lockGame() {
  if (pauseOpen) return;
  if (controlsEnabled) {
    locked = true;
    return;
  }
  // Browsers reject the pointer-lock promise when relocking too soon after an
  // Escape exit; that denial is expected, not a page error.
  renderer.domElement.requestPointerLock()?.catch?.(() => {});
}

renderer.domElement.addEventListener('click', lockGame);
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  // Touch play has no browser pointer-lock lifecycle. A touch gesture or
  // emulated touch environment must never enter the desktop pause path.
  // The map and interaction modals also exit pointer lock deliberately;
  // that release must not stack pause underneath the modal. Modal state is
  // read from the DOM because those elements are wired up below this handler.
  const mapOverlayOpen = !document.querySelector('#map-overlay')?.classList.contains('hidden');
  const interactionPanelOpen = !document.querySelector('#interaction-panel')?.classList.contains('hidden');
  if (shouldAutoPauseOnPointerLockLoss({
    controlsEnabled,
    locked,
    pauseOpen,
    mapOpen: mapOverlayOpen,
    interactionOpen: interactionPanelOpen
  })) togglePause(true);
});
document.addEventListener('mousemove', e => {
  if (!locked || pauseOpen || controlsEnabled) return;
  yaw -= e.movementX * 0.0025;
  pitch -= e.movementY * 0.0018;
  pitch = THREE.MathUtils.clamp(pitch, -0.05, 0.65);
});

const touchStick = document.querySelector('#touch-stick');
const touchKnob = document.querySelector('#touch-knob');
const touchLook = document.querySelector('#touch-look');
const touchInteract = document.querySelector('#touch-interact');
const touchMap = document.querySelector('#touch-map');
const touchPause = document.querySelector('#touch-pause');

function resetTouchStick() {
  touchAxes.x = 0;
  touchAxes.z = 0;
  touchKnob.style.transform = 'translate(0, 0)';
}

touchStick?.addEventListener('pointerdown', event => {
  if (!controlsEnabled) return;
  event.preventDefault();
  touchStickId = event.pointerId;
  touchStick.setPointerCapture(event.pointerId);
  lockGame();
});

touchStick?.addEventListener('pointermove', event => {
  if (event.pointerId !== touchStickId) return;
  const rect = touchStick.getBoundingClientRect();
  const max = rect.width * .34;
  const dx = event.clientX - (rect.left + rect.width / 2);
  const dy = event.clientY - (rect.top + rect.height / 2);
  const distance = Math.hypot(dx, dy) || 1;
  const scale = Math.min(1, max / distance);
  const x = dx * scale;
  const y = dy * scale;
  touchAxes.x = x / max;
  touchAxes.z = -y / max;
  touchKnob.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
});

function releaseTouchStick(event) {
  if (event.pointerId !== touchStickId) return;
  touchStickId = null;
  resetTouchStick();
}
touchStick?.addEventListener('pointerup', releaseTouchStick);
touchStick?.addEventListener('pointercancel', releaseTouchStick);

touchLook?.addEventListener('pointerdown', event => {
  if (!shouldEnableTouchLook(inputCapabilities)) return;
  event.preventDefault();
  touchLookId = event.pointerId;
  touchLookX = event.clientX;
  touchLookY = event.clientY;
  touchLook.setPointerCapture(event.pointerId);
  lockGame();
});

touchLook?.addEventListener('pointermove', event => {
  if (event.pointerId !== touchLookId || pauseOpen || !locked) return;
  event.preventDefault();
  const dx = event.clientX - touchLookX;
  const dy = event.clientY - touchLookY;
  touchLookX = event.clientX;
  touchLookY = event.clientY;
  yaw -= dx * .009;
  pitch -= dy * .006;
  pitch = THREE.MathUtils.clamp(pitch, -0.05, 0.65);
});

function releaseTouchLook(event) {
  if (event.pointerId === touchLookId) touchLookId = null;
}
touchLook?.addEventListener('pointerup', releaseTouchLook);
touchLook?.addEventListener('pointercancel', releaseTouchLook);

touchInteract?.addEventListener('click', () => {
  if (!pauseOpen && !mapOpen && activeInteraction) openInteraction(activeInteraction);
});
touchMap?.addEventListener('click', () => {
  if (!pauseOpen) toggleMap(!mapOpen);
});
touchPause?.addEventListener('click', () => {
  togglePause(!pauseOpen);
});

resume.addEventListener('click', () => {
  togglePause(false);
  lockGame();
});

const interactionPrompt = document.querySelector('#interaction-prompt');
const interactionPanel = document.querySelector('#interaction-panel');
const interactionTitle = document.querySelector('#interaction-title');
const interactionText = document.querySelector('#interaction-text');
const interactionClose = document.querySelector('#interaction-close');
const mapOverlay = document.querySelector('#map-overlay');
const mapPlayer = document.querySelector('#map-player');
const worldMapSvg = document.querySelector('#world-map-svg');
const mapRoads = document.querySelector('#map-roads');
const mapRail = document.querySelector('#map-rail');
const mapPark = document.querySelector('#map-park');

function mapPoint([x,z]) { return `${x},${z}`; }

function buildWorldMap() {
  if (!worldMapSvg) return;
  mapRoads.replaceChildren();
  for (const road of VERIFIED_ROADS) {
    const line = document.createElementNS('http://www.w3.org/2000/svg','line');
    line.setAttribute('x1', road[1][0]); line.setAttribute('y1', road[1][1]);
    line.setAttribute('x2', road[2][0]); line.setAttribute('y2', road[2][1]);
    if (road[0] === 'Avenue Stuart' || road[0] === 'Rue Saint-Roch') line.classList.add('major');
    line.dataset.name = road[0];
    mapRoads.appendChild(line);
  }
  mapPark.setAttribute('points', PARK_POLYGON.map(mapPoint).join(' '));
}
function addRailwayToMap(features) {
  if (!mapRail) return;
  mapRail.replaceChildren();
  for (const feature of features || []) {
    const geometry = feature.geometry_local_m;
    if (!geometry) continue;
    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : (geometry.type === 'MultiLineString' ? geometry.coordinates : []);
    for (const points of lines) {
      if (!Array.isArray(points) || points.length < 2) continue;
      for (let i=0; i<points.length-1; i++) {
        const line = document.createElementNS('http://www.w3.org/2000/svg','line');
        line.setAttribute('x1', points[i][0]); line.setAttribute('y1', points[i][1]);
        line.setAttribute('x2', points[i+1][0]); line.setAttribute('y2', points[i+1][1]);
        mapRail.appendChild(line);
      }
    }
  }
}
buildWorldMap();
let activeInteraction = null;
let mapOpen = false;
const traceEmitter = new TraceEmitter();
window.__emptyhellTraceEvents = traceEmitter.events;

function nearestInteraction() {
  if (!locked || pauseOpen || mapOpen) return null;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hits = ray.intersectObjects(interactables, false);
  return selectInteractionTarget(hits, { maxDistance: 5.5 });
}

let interactionUpdateTimer = 0;
function updateInteraction(dt = 0) {
  interactionUpdateTimer -= dt;
  if (interactionUpdateTimer > 0) return;
  interactionUpdateTimer = 0.08;
  const target = nearestInteraction();
  activeInteraction = target;
  const promptText = target ? 'OBSERVE  ·  ' + target.userData.interaction.title : '';
  if (valueChanged(updateInteraction.promptText, promptText)) {
    updateInteraction.promptText = promptText;
    interactionPrompt.classList.toggle('hidden', !target);
    if (target) { interactionPrompt.textContent = promptText; soundscape.ui('tick'); }
  }
  if (touchInteract && valueChanged(touchInteract.disabled, !target)) {
    touchInteract.disabled = !target;
  }
}

function openInteraction(target) {
  if (target === routineNpcBody) {
    routineNpcObservations += 1;
    const observedSegment = routineNpcSegment || 'unknown';
    routineNpcObservedSegments.add(observedSegment);
    try {
      localStorage.setItem('emptyhell.routine-observations.v1', String(routineNpcObservations));
      localStorage.setItem('emptyhell.routine-observed-segments.v1', JSON.stringify([...routineNpcObservedSegments]));
    } catch {}
    if (routineNpcObservedSegments.size >= 3) {
      learnFact(routineNpcMemory, {
        id: 'routine-person-pattern',
        type: 'routine',
        value: 'moves-between-recurring-places',
        confidence: 0.9,
        source: 'repeated-observation'
      });
      try { localStorage.setItem('emptyhell.routine-memory.v1', JSON.stringify(routineNpcMemory)); } catch {}
    }
    if (routineNpcObservedSegments.size >= 3) {
      routineNpcBody.userData.interaction.text = 'You have seen this person here before. The pattern is becoming familiar.';
    } else if (routineNpcObservedSegments.size >= 2) {
      routineNpcBody.userData.interaction.text = 'You recognize them. They seem to return to the same places.';
    }
  }
  if (target === powerAccess) activatePowerAccess();
  if (target === chamberReceiver && target.userData.chamberState === 'active') completeChamber();
  if (target === descentHatch && target.userData.descentState === 'active') openDescent();
  if (target === sublevelReceiver && target.userData.sublevelState === 'entered') completeSublevelSignal();
  if (target === stairwellDoor) completeStairwell();
  if (target === meterPanel) restoreMeter();
  if (target === rooftopDoor) openRooftop();

  if (!target) return;
  if (target.userData.signalId) discoverSignal(target.userData.signalId);
  if (target.userData === routeDestination?.userData && target.userData.routeState === 'open') reachRouteDestination();
  if (target.userData === nextTransmission?.userData && target.userData.routeState === 'active') completeTransmission();
  if (target.userData === encounterSite?.userData && target.userData.encounterState === 'active') completeEncounter();
  if (target.userData === encounterDoor?.userData && target.userData.doorState === 'active') openEncounterDoor();
  if (target.userData === signalFragment?.userData && target.userData.fragmentState === 'active') findSignalFragment();
  if (target.userData === signalTerminal?.userData && target.userData.trailState === 'active') reachSignalTrail();
  const data = target.userData.interaction;
  soundscape.ui(target.userData.signalId ? 'signal'
    : /COMPLETE|OPEN|HEARD|FOUND/.test(data.title) ? 'objective' : 'observe');
  soundscape.setDucked(true);
  traceEmitter.emit({
    location: {
      x: Number(player.position.x.toFixed(2)),
      z: Number(player.position.z.toFixed(2))
    },
    target: target.userData.traceId || data.title,
    action: 'interact',
    result: data.title,
    worldStateChange: target.userData.worldStateChange || null
  });
  interactionTitle.textContent = data.title;
  interactionText.textContent = data.text;
  interactionPanel.classList.remove('hidden');
  syncTouchControls();
  interactionClose.focus();
  if (document.pointerLockElement) document.exitPointerLock();
}

function toggleMap(open) {
  mapOpen = open;
  soundscape.setDucked(open || pauseOpen);
  soundscape.ui(open ? 'open' : 'close');
  mapOverlay.classList.toggle('hidden', !open);
  if (open && mapPlayer) {
    mapPlayer.style.left = ((player.position.x - WORLD.minX) / (WORLD.maxX - WORLD.minX)) * 100 + '%';
    mapPlayer.style.top = ((player.position.z - WORLD.minZ) / (WORLD.maxZ - WORLD.minZ)) * 100 + '%';
  }
  syncTouchControls();
  if (open) document.querySelector('#map-close')?.focus();
  else if (!pauseOpen) renderer.domElement.focus?.();
  if (open && document.pointerLockElement) document.exitPointerLock();
  if (!open && !pauseOpen) lockGame();
}

interactionClose.addEventListener('click', () => {
  interactionPanel.classList.add('hidden');
  soundscape.setDucked(pauseOpen || mapOpen);
  soundscape.ui('close');
  syncTouchControls();
  if (!pauseOpen && !mapOpen) lockGame();
});

addEventListener('keydown', event => {
  if (event.code === 'KeyE' && activeInteraction && !interactionPanel.classList.contains('hidden')) return;
  if (event.code === 'KeyE' && activeInteraction && !pauseOpen && !mapOpen) openInteraction(activeInteraction);
  if (event.code === 'KeyM' && !pauseOpen && interactionPanel.classList.contains('hidden')) {
    event.preventDefault();
    toggleMap(!mapOpen);
  }
});

mapOverlay.addEventListener('click', event => {
  if (event.target === mapOverlay) toggleMap(false);
});
const mapClose = document.querySelector('#map-close');
mapClose.addEventListener('click', () => toggleMap(false));

const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
const movementController = new PlayerMovementController({
  walkSpeed: aesthetic.movement.walkSpeed,
  runSpeed: aesthetic.movement.runSpeed,
  walkResponse: 18,
  runResponse: 16,
  stopResponse: 24
});
const cameraController = new PlayerCameraController({
  distance: aesthetic.camera.distance,
  height: aesthetic.camera.height,
  minDistance: 0.8,
  collisionMargin: 0.18
});
const clock = new THREE.Clock();
const worldClockStorageKey = 'emptyhell.world-clock.v1';
const savedWorldMinutes = (() => {
  try {
    return parseSavedWorldMinutes(localStorage.getItem(worldClockStorageKey));
  } catch { return 8 * 60; }
})();
const worldClock = new WorldClock({ minutes: savedWorldMinutes, minutesPerRealSecond: 1 });
let worldClockSaveTimer = 0;
const worldClockDisplay = document.querySelector('#world-clock');
const routineNpcRoutine = [
  { id: 'home', start: 0, end: 480, location: 'home' },
  { id: 'library', start: 480, end: 720, location: 'library' },
  { id: 'street', start: 720, end: 1020, location: 'street' },
  { id: 'home', start: 1020, end: 1440, location: 'home' }
];

const routineNpcAnchors = {
  home: new THREE.Vector3(20, 0, 30),
  library: new THREE.Vector3(-20, 0, 12),
  street: new THREE.Vector3(44, 0, 28)
};

const routineNpc = new THREE.Group();
routineNpc.name = 'Routine NPC';
const routineNpcCoat = new THREE.MeshStandardMaterial({ color:aesthetic.palette.clothing, roughness:.92 });
const routineNpcSkin = new THREE.MeshStandardMaterial({ color:aesthetic.palette.skin, roughness:.94 });
const routineNpcBody = new THREE.Mesh(new THREE.CapsuleGeometry(.28,.55,6,10), routineNpcCoat);
routineNpcBody.position.set(0,1.05,0);
routineNpcBody.castShadow = !mobileViewport;
routineNpcBody.receiveShadow = true;
routineNpc.add(routineNpcBody);

const routineNpcJacket = new THREE.MeshStandardMaterial({ color:0x272b2e, roughness:.86, metalness:.04 });
const routineNpcPants = new THREE.MeshStandardMaterial({ color:0x15181b, roughness:.9, metalness:.02 });
const routineNpcShoe = new THREE.MeshStandardMaterial({ color:0x08090a, roughness:.72, metalness:.12 });
const routineNpcHair = new THREE.MeshStandardMaterial({ color:0x201a18, roughness:.95, metalness:0 });
const npcPart = (geometry, material, position) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = !mobileViewport;
  mesh.receiveShadow = true;
  routineNpc.add(mesh);
  return mesh;
};
const routineNpcHead = npcPart(new THREE.SphereGeometry(.22,16,12), routineNpcSkin, [0,1.72,0]);
const routineNpcNeck = npcPart(new THREE.CylinderGeometry(.095,.11,.13,8), routineNpcSkin, [0,1.53,0]);
const routineNpcHairCap = npcPart(new THREE.SphereGeometry(.225,16,8,0,Math.PI*2,0,Math.PI*.48), routineNpcHair, [0,1.79,0]);
routineNpcHairCap.scale.set(1.02,.72,1.02);
const routineNpcJacketFront = npcPart(new THREE.BoxGeometry(.40,.22,.10), routineNpcJacket, [0,1.24,-.26]);
routineNpcJacketFront.rotation.x = -.08;
for (const side of [-1,1]) {
  npcPart(new THREE.SphereGeometry(.12,10,8), routineNpcJacket, [side*.34,1.32,0]);
  const arm = npcPart(new THREE.CapsuleGeometry(.09,.42,5,9), routineNpcJacket, [side*.40,1.08,0]);
  arm.rotation.z = side*.08;
  npcPart(new THREE.CapsuleGeometry(.105,.48,5,9), routineNpcPants, [side*.13,.54,0]);
  npcPart(new THREE.BoxGeometry(.22,.12,.42), routineNpcShoe, [side*.13,.20,-.09]);
}

routineNpcBody.userData.interaction = {
  title: 'PERSON / OBSERVE',
  text: 'Someone is here. Nothing about them asks for your attention.'
};
routineNpcBody.userData.traceId = 'routine-person';
routineNpcBody.userData.worldStateChange = 'routine-observed';
interactables.push(routineNpcBody);
scene.add(routineNpc);
let routineNpcSegment = null;
let routineNpcObservations = 0;
let routineNpcObservedSegments = new Set();
let routineNpcMemory = createMemory();
let routineNpcAwareness = buildAwareness({ canSeePlayer: false, distance: null });
let routineNpcAwarenessTimer = 0;
let routineNpcMemoryElapsed = 0;
let routineNpcLastMemoryObservation = -Infinity;
try {
  routineNpcObservations = Number(localStorage.getItem('emptyhell.routine-observations.v1') || 0);
  routineNpcObservedSegments = new Set(JSON.parse(localStorage.getItem('emptyhell.routine-observed-segments.v1') || '[]'));
  const storedMemory = JSON.parse(localStorage.getItem('emptyhell.routine-memory.v1') || 'null');
  if (storedMemory && Array.isArray(storedMemory.observations) && Array.isArray(storedMemory.facts)) routineNpcMemory = storedMemory;
} catch {}
window.__emptyhellRoutineNpcReady = true;
window.__emptyhellRoutineNpcAwarenessReady = true;
window.__emptyhellRoutineNpcAwareness = routineNpcAwareness;

function updateRoutineNpc(dt = 0) {
  routineNpcAwarenessTimer -= dt;
  routineNpcMemoryElapsed += dt;
  if (routineNpcAwarenessTimer <= 0 && typeof player !== 'undefined') {
    routineNpcAwarenessTimer = 0.25;
    const npcEye = new THREE.Vector3();
    routineNpcHead.getWorldPosition(npcEye);
    npcEye.y += .08;
    const playerPoint = player.position.clone();
    playerPoint.y += 1.45;
    const toPlayer = playerPoint.sub(npcEye);
    const distance = toPlayer.length();
    let lineOfSight = false;
    if (distance > 0) {
      toPlayer.normalize();
      const sightRay = new THREE.Raycaster(npcEye, toPlayer, .2, distance);
      const blockers = sightRay.intersectObjects(collisionMeshes, false);
      lineOfSight = blockers.length === 0;
    }
    const visible = canPerceive({ distance, radius: 8, lineOfSight });
    routineNpcAwareness = buildAwareness({
      canSeePlayer: visible,
      distance,
      playerAction: visible && activeInteraction ? 'interact' : null
    });
    if (visible && shouldRunExpensiveUpdate(routineNpcMemoryElapsed, 0.5) && worldClock.minutes - routineNpcLastMemoryObservation >= 5) {
      routineNpcMemoryElapsed = 0;
      routineNpcLastMemoryObservation = worldClock.minutes;
      rememberObservation(routineNpcMemory, {
        type: 'player-seen',
        value: routineNpcSegment || 'unknown',
        at: worldClock.minutes
      });
      if (routineNpcMemory.observations.length >= 2) {
        learnFact(routineNpcMemory, {
          id: 'player-familiar',
          type: 'player-familiarity',
          value: 'seen-before',
          confidence: Math.min(1, routineNpcMemory.observations.length / 5),
          source: 'repeated-observation'
        });
      }
      try { localStorage.setItem('emptyhell.routine-memory.v1', JSON.stringify(routineNpcMemory)); } catch {}
    }
    routineNpc.userData.awareness = routineNpcAwareness;
    window.__emptyhellRoutineNpcAwareness = routineNpcAwareness;
  }
  const segment = getRoutineSegment(routineNpcRoutine, worldClock.minutes);
  if (!segment) return;
  if (segment.id !== routineNpcSegment) {
    routineNpcSegment = segment.id;
    const anchor = routineNpcAnchors[segment.location];
    if (anchor) routineNpc.position.copy(anchor);
  }
  routineNpc.rotation.y = segment.id === 'street' ? Math.PI * .5 : segment.id === 'library' ? -Math.PI * .25 : 0;
  routineNpcBody.position.y = 1.05 + (reducedMotion ? 0 : Math.sin(simulationTime * 1.8) * .018);
}

const cameraPosition = new THREE.Vector3();
const cameraLookTarget = new THREE.Vector3();
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let cameraInitialized = false;

function move(dt) {
  if (!locked || pauseOpen || !worldReady) return;

  direction.set(0,0,0);
  if (keys.has('KeyW')) direction.z -= 1;
  if (keys.has('KeyS')) direction.z += 1;
  if (keys.has('KeyA')) direction.x -= 1;
  if (keys.has('KeyD')) direction.x += 1;
  if (controlsEnabled) {
    direction.x += touchAxes.x;
    direction.z += touchAxes.z;
  }

  const sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const movement = movementController.update({
    input: direction,
    sprinting,
    velocity,
    dt
  });

  const forward = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  const delta = new THREE.Vector3();
  delta.addScaledVector(forward, movement.velocity.z * dt);
  delta.addScaledVector(right, movement.velocity.x * dt);
  tryMove(delta.x, delta.z);

  const speedRatio = THREE.MathUtils.clamp(movement.speed / movementController.runSpeed, 0, 1);
  const rayTarget = new THREE.Vector3(
    player.position.x,
    player.position.y + cameraController.height,
    player.position.z
  );
  const horizontal = Math.cos(pitch) * cameraController.distance;
  const desired = new THREE.Vector3(
    rayTarget.x - Math.sin(yaw) * horizontal,
    rayTarget.y + Math.sin(pitch) * cameraController.distance,
    rayTarget.z - Math.cos(yaw) * horizontal
  );
  const cameraRay = desired.clone().sub(rayTarget);
  const cameraLength = cameraRay.length();
  cameraRay.normalize();
  const raycaster = new THREE.Raycaster(rayTarget, cameraRay, 0.35, cameraLength);
  const hits = raycaster.intersectObjects(collisionMeshes, false);
  const collisionDistance = hits.length ? hits[0].distance : null;

  const targetFov = reducedMotion ? aesthetic.camera.fov : THREE.MathUtils.lerp(aesthetic.camera.fov, aesthetic.camera.fov + 1.5, speedRatio);
  camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 9, dt);
  camera.updateProjectionMatrix();

  cameraController.update({
    player,
    camera,
    yaw,
    pitch,
    dt,
    speedRatio,
    reducedMotion,
    collisionDistance
  });
}

function updateWorldLighting() {
  const light = getWorldLighting(worldClock.minutes);
  moon.color.setHex(light.sunColor);
  moon.intensity = mobileViewport ? light.sunIntensity * 0.88 : light.sunIntensity;
  hemi.intensity = mobileViewport ? light.hemiIntensity * 0.94 : light.hemiIntensity;
  warm.intensity = mobileViewport ? light.warmIntensity * 0.82 : light.warmIntensity;
  scene.fog.color.setHex(light.fogColor);
  scene.fog.density = light.fogDensity;
  skyMaterial.uniforms.topColor.value.setHex(light.skyTopColor);
  skyMaterial.uniforms.horizonColor.value.setHex(light.skyHorizonColor);
  skyMaterial.uniforms.bottomColor.value.setHex(0x08090b);
  const hour = worldClock.minutes / 60;
  const nightFactor = hour < 6 ? 1 : hour < 8 ? 1 - (hour - 6) / 2 : hour < 17 ? 0 : hour < 20 ? (hour - 17) / 3 : 1;
  windowWarmMat.emissiveIntensity = .08 + nightFactor * .72;
  scene.background.setHex(light.fogColor);
}

let shadowRefreshTimer = 0;
let lastClockDisplay = null;
let lastFrozenRender = 0;
function animate() {
  requestAnimationFrame(animate);
  const frozen = isSimulationFrozen({
    pauseOpen,
    mapOpen,
    interactionOpen: !interactionPanel.classList.contains('hidden')
  });
  if (frozen) {
    // Static frame: skip all per-frame world work, render at 10fps.
    syncTouchControls();
    const now = performance.now();
    if (now - lastFrozenRender >= 100) {
      lastFrozenRender = now;
      renderer.render(scene, camera);
    }
    return;
  }
  // shadowMap.autoUpdate is off for performance, but without needsUpdate the
  // shadow map is never rendered at all. Refresh every shadowRefreshInterval
  // frames (~4x/sec on hardware) so the player, NPC and moved doors keep live
  // shadows without a full shadow pass every frame.
  if (!frozen) shadowRefreshTimer += 1;
  if (!frozen && shadowRefreshTimer >= shadowRefreshInterval) {
    shadowRefreshTimer = 0;
    renderer.shadowMap.needsUpdate = true;
  }
  const dt = simulationDelta(Math.min(clock.getDelta(), .05), frozen);
  simulationTime += dt;
  worldClock.update(dt);
  worldClockSaveTimer += dt;
  if (worldClockSaveTimer >= 10) {
    worldClockSaveTimer = 0;
    try { localStorage.setItem(worldClockStorageKey, String(worldClock.minutes)); } catch {}
  }
  if (worldClockDisplay && valueChanged(lastClockDisplay, worldClock.display)) {
    lastClockDisplay = worldClock.display;
    worldClockDisplay.textContent = lastClockDisplay;
  }
  updateWorldLighting();
  updateRoutineNpc(dt);
  move(dt);
  soundscape.update(dt, {
    speed: locked && !pauseOpen && !mapOpen ? Math.hypot(velocity.x, velocity.z) : 0,
    hour: worldClock.minutes / 60
  });
  updateSnow(dt);

  const moving = locked && (Math.abs(velocity.x) + Math.abs(velocity.z) > .15);
  const speedRatio = THREE.MathUtils.clamp(Math.hypot(velocity.x, velocity.z) / 7, 0, 1);
  const bob = reducedMotion ? 0 : (moving
    ? Math.sin(simulationTime * (10.5 + speedRatio * 2.5)) * .018 * speedRatio
    : 0);
  player.position.y = bob;
  player.rotation.y = yaw;

  for (const source of streetLights) {
    const flicker = Math.sin(simulationTime * 5.7 + source.seed) * .025 + Math.sin(simulationTime * 13.1 + source.seed * 1.7) * .012;
    const restored = source.restored || powerRestored;
    const target = restored ? source.base : source.base * .18;
    source.light.intensity = target * (1 + flicker);
    if (source.bulb) source.bulb.material.emissiveIntensity = restored ? .8 : .12;
  }

  if (encounterBeacon.visible) {
    const pulse = .5 + .5 * Math.sin(simulationTime * 2.4);
    beaconRing.scale.setScalar(.92 + pulse * .12);
    beaconRing.rotation.z += dt * (.22 + pulse * .08);
    beaconLight.intensity = .42 + pulse * .42;
    encounterBeaconMat.emissiveIntensity = .25 + pulse * .35;
  }

  if (!frozen) updateInteraction(dt);
  // Keep touch controls derived from the authoritative modal state. The
  // setter caches, so this per-frame sync writes to the DOM only on change
  // while still closing any initialization-order race.
  syncTouchControls();
  // Shadow frustum follows the player in snapped cells so the tight
  // 140m shadow camera stays sharp without swimming every frame.
  const shadowCellX = Math.round(player.position.x / 8) * 8;
  const shadowCellZ = Math.round(player.position.z / 8) * 8;
  if (valueChanged(animate.shadowCell, shadowCellX + '/' + shadowCellZ)) {
    animate.shadowCell = shadowCellX + '/' + shadowCellZ;
    moon.position.set(shadowCellX - 45, 55, shadowCellZ + 32);
    moon.target.position.set(shadowCellX, 0, shadowCellZ);
    moon.target.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true;
  }
  renderer.render(scene, camera);
}

addEventListener('beforeunload', () => {
  try { localStorage.setItem(worldClockStorageKey, String(worldClock.minutes)); } catch {}
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const budget = getRenderBudget({
    mobile: window.matchMedia('(max-width: 800px), (pointer: coarse)').matches,
    devicePixelRatio, width: innerWidth, height: innerHeight,
    software: softwareRenderer
  });
  renderer.setPixelRatio(budget.pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  syncTouchControls();
  cameraInitialized = false;
  cameraController.reset();
});

const loadingScreen = document.querySelector('#loading');
const loadingStarted = performance.now();
let loadingFinished = false;
const finishLoading = () => {
  if (!loadingScreen || loadingScreen.classList.contains('hidden')) return;
  const elapsed = performance.now() - loadingStarted;
  if (window.__emptyhellWorldReady || elapsed > 4500) { loadingFinished = true; loadingScreen.classList.add('hidden'); loadingScreen.setAttribute('aria-hidden', 'true'); }
  else setTimeout(finishLoading, 100);
};
finishLoading();
animate();
