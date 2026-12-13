// REI TUNING — cinematic 3D intro that lands seamlessly on a live 3D hero. Uses the supplied BMW M4 GT3 GLB unchanged (geometry/UVs/textures);
// only material parameters are tuned at runtime and the rear-light cluster gets a progressive emissive reveal.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { gsap } from 'gsap';
import { createAudio, EVENTS } from './audio.js';

const isMobile = () => matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 600;


/* ---------- backfire flames at the model's real exhaust outlet (single round tip, rear-left corner of the bumper) ---------- */
// two outlets, measured on the GLB by raycast (left = +X, right = -X when viewed from behind); both exit towards the rear, splayed outward
const OUTLETS = [
  { tip: new THREE.Vector3(0.595, 0.666, -2.235), axis: new THREE.Vector3(0.34, -0.05, -1).normalize() },
  { tip: new THREE.Vector3(-0.62, 0.671, -2.255), axis: new THREE.Vector3(-0.34, -0.05, -1).normalize() }
];
const FLAME_GLSL = `
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n2(p);p=p*2.07+vec2(3.1,1.7);a*=.5;}return v;}
// blackbody-ish ramp: deep red → orange → yellow → white-hot
vec3 ramp(float t){ vec3 c=mix(vec3(0.),vec3(.55,.04,0.),smoothstep(0.,.18,t));
  c=mix(c,vec3(1.,.3,.02),smoothstep(.14,.4,t)); c=mix(c,vec3(1.,.66,.12),smoothstep(.36,.62,t)); c=mix(c,vec3(1.,.9,.55),smoothstep(.6,.82,t)); return mix(c,vec3(1.,1.,.94),smoothstep(.82,1.,t)); }`;
// a backfire jet: shoots out of the tip in ~25 ms, ragged turbulent licks, white-hot core, then lifts off the tip and burns out
function makeFlame() {
  const geo = new THREE.PlaneGeometry(1, 1); geo.translate(.5, 0, 0);                      // root at origin, +X = flame axis
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide,
    uniforms: { uI: { value: 0 }, uT: { value: 0 }, uSeed: { value: 0 }, uLift: { value: 0 }, uFace: { value: 1 }, uBreak: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `precision highp float;varying vec2 vUv;uniform float uI,uT,uSeed,uLift,uFace,uBreak;${FLAME_GLSL}
      void main(){
        float u=vUv.x, v=vUv.y*2.-1.;
        float wp=(.07+.5*pow(u,.7))*(1.-smoothstep(.62,1.,u));                     // jet cone that pinches into a ragged tip
        vec2 q=vec2(u*4.2-uT*34.+uSeed*1.7, v*2.6+uSeed*3.1);
        vec2 w=vec2(fbm(q*1.3+vec2(uT*6.,0.)),fbm(q*1.3+vec2(4.2,uT*5.)));
        float n=fbm(q+w*1.6);                                                          // domain-warped turbulence
        float d=abs(v+(w.y-.5)*.55*u)/max(wp,.001);                                  // licks wander sideways downstream
        float edge=(n-.45)*(1.5+2.2*uBreak)*(.25+u);                                                // erosion grows toward the tip
        float body=smoothstep(1.05,.35,d-edge)*smoothstep(0.,.02,u)*(1.-smoothstep(.72,1.,u+(n-.5)*.35));
        body*=smoothstep(uLift,uLift+.18,u+(n-.5)*.2);                                // dying flames detach from the outlet
        body*=smoothstep(.2,.5,fbm(q*.7+w)+.62-.75*uBreak);                            // and tear into separate tongues as they age
        float core=exp(-d*d*9.)*(1.-smoothstep(.05,.5,u))*smoothstep(.0,.04,u)*(1.-uBreak);      // white-hot jet core near the tip
        float heat=clamp((body*(.25+1.05*n)*(1.-.6*u)+core*.85)*(.4+.6*uI),0.,1.);
        heat=pow(heat,1.15);
        heat*=smoothstep(1.,.7,abs(v))*uFace;                                         // never show the quad's edges
        vec3 col=ramp(heat)*(.95+.45*heat);                                           // boost the hot core only: no hue clipping
        col+=vec3(.25,.4,1.)*core*smoothstep(.1,0.,u)*.7*uI*(1.-uLift);               // blue ignition at the pipe
        gl_FragColor=vec4(col*clamp(uI*1.8,0.,1.),1.);
      }`
  });
  const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = 10; return m;
}
function makeFlash() {          // detonation bloom right at the outlet
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    uniforms: { uI: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.);mv.xy+=position.xy*modelMatrix[0].x;gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'precision highp float;varying vec2 vUv;uniform float uI;void main(){float r=length(vUv-.5)*2.;float a=exp(-r*r*6.)*uI;vec3 c=vec3(1.,.55,.18)*a*1.4+vec3(1.,.95,.85)*exp(-r*r*45.)*uI*1.6;gl_FragColor=vec4(c,1.);}'
  })); m.renderOrder = 11; return m;
}
// sparks: glowing fuel/carbon embers thrown out with every pop; positions are a pure function of time (seekable)
function makeSparks(max) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(max), 1));
  g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(max), 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    uniforms: { uScale: { value: 600 } },
    vertexShader: 'attribute float aA,aS;varying float vA;uniform float uScale;void main(){vA=aA;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=max(1.5,aS*uScale/-mv.z);gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'precision highp float;varying float vA;void main(){float r=length(gl_PointCoord-.5)*2.;float a=(exp(-r*r*9.)+.25*smoothstep(1.,.3,r))*vA;vec3 c=mix(vec3(1.,.28,.03),vec3(1.,.92,.6),vA*vA);gl_FragColor=vec4(c*a*2.4,1.);}'
  }));
  m.frustumCulled = false; m.renderOrder = 12; return m;
}
// smoke: dark, unburnt-fuel puffs that roll out after each pop and hang in the air
function makeSmoke() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, fog: false,
    uniforms: { uA: { value: 0 }, uT: { value: 0 }, uSeed: { value: 0 }, uHot: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `precision highp float;varying vec2 vUv;uniform float uA,uT,uSeed,uHot;${FLAME_GLSL}
      void main(){vec2 p=vUv-.5;float r=length(p)*2.;float n=fbm(p*3.4+vec2(uSeed*7.,uT*.6+uSeed));
        float a=smoothstep(1.,.2,r+(n-.5)*.9)*(.45+.8*n)*uA;
        vec3 c=mix(vec3(.05,.045,.04),vec3(.55,.2,.05),uHot*smoothstep(.6,0.,r));
        gl_FragColor=vec4(c,clamp(a,0.,.85));}`
  }));
  m.renderOrder = 9; m.visible = false; return m;
}
const hash = i => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
// flame state for one outlet as a pure function of timeline time (deterministic → seekable)
function flameAt(t, side) {
  let I = 0, big = 0, age = 1, sz = 0;
  for (const [te, s, sd] of EVENTS) {
    if (sd !== 2 && sd !== side) continue;
    const dt = t - te; if (dt < 0) continue;
    const tau = .045 + .16 * s, v = Math.min(1, dt / .012) * Math.exp(-dt / tau) * (.5 + .8 * s);
    if (v > I) { I = v; age = dt; sz = s; }
    if (s > .9) big = Math.max(big, Math.exp(-dt / .25));
  }
  return { I, big, age, sz };
}

/* ---------- procedural HDR studio (float values > 1, prefiltered with PMREM) ---------- */
function buildStudio() {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(60, 30, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(.012, .012, .014), side: THREE.BackSide }));
  room.position.y = 12; s.add(room);
  const box = (w, h, d, x, y, z, v, tint = [1, 1, 1]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint[0] * v, tint[1] * v, tint[2] * v) }));
    m.position.set(x, y, z); s.add(m);
  };
  box(1.4, .08, 18, 0, 9, 0, 14);                  // overhead strip (long highlight down the roof/boot)
  box(.1, 5, 14, -9, 4, 0, 9);                      // left tall strip
  box(.1, 5, 14, 9, 4, 0, 6, [1, .96, .92]);        // right tall strip, a little warmer
  box(14, 3.5, .1, 0, 3, 14, 4);                    // front softbox (silhouette backlight)
  box(10, .1, 4, 0, 7, -10, 2.2);                   // soft rear top
  box(.1, 2.5, 5, -7, 1.2, -7, 3, [.9, .95, 1]);    // low cool kicker, rear-left
  return s;
}

/* ---------- canvases for backdrop / floor ---------- */
function radial(size, stops, cy = .5) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size * cy, 0, size / 2, size * cy, size / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// final resting framing = the homepage hero (car sits right of the copy on desktop, above it on portrait)
/* ---------- garage: cars that drive across the page between the sections ---------- */
const WHEEL_RE = /wheel|tire|tyre|rim\b|felge|rad_/i, NOT_WHEEL_RE = /steer|spare|brake|caliper|arch|cover|well/i;
// put an arbitrary car GLB on the floor at the origin, facing +Z, at a real-world length (metres)
function fitCar(obj, spec = {}) {
  const inner = new THREE.Group(); inner.add(obj); obj.rotation.y = (spec.rotY || 0) * Math.PI / 180;
  inner.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(inner), size = box.getSize(new THREE.Vector3());
  if (size.x > size.z * 1.15) { obj.rotation.y += Math.PI / 2; inner.updateMatrixWorld(true); box.setFromObject(inner); box.getSize(size); }
  const s = (spec.length || 4.7) / Math.max(size.x, size.z); inner.scale.setScalar(s); inner.updateMatrixWorld(true); box.setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3()); inner.position.set(-c.x, -box.min.y, -c.z);
  const holder = new THREE.Group(); holder.add(inner); holder.updateMatrixWorld(true); return holder;
}
// gather the spinning wheel meshes into 4 pivots at the hub centres so they can roll (axis = car's lateral X)
function rigWheels(holder) {
  holder.updateMatrixWorld(true);
  const groups = {}, meshes = [];
  holder.traverse(o => { if (o.isMesh) meshes.push(o); });
  const named = meshes.filter(m => /^REI_Wheel_/.test(m.name));
  const list = named.length ? named : meshes.filter(m => WHEEL_RE.test(m.name + ' ' + (m.parent?.name || '')) && !NOT_WHEEL_RE.test(m.name + ' ' + (m.parent?.name || '')));
  const c = new THREE.Vector3(), b = new THREE.Box3();
  for (const m of list) {
    b.setFromObject(m); b.getCenter(c);
    const key = named.length ? m.name.slice(10, 12) : (c.x > 0 ? 'L' : 'R') + (c.z > 0 ? 'F' : 'B');
    (groups[key] ||= []).push(m);
  }
  const wheels = [];
  for (const k in groups) {
    if (!named.length && groups[k].length > 12) continue;                      // too generic a match → leave static
    const gb = new THREE.Box3(); groups[k].forEach(m => gb.expandByObject(m));
    const sz = gb.getSize(new THREE.Vector3()); if (sz.y < .25 || sz.y > 1.2) continue;  // not wheel-sized
    const pivot = new THREE.Object3D(); pivot.position.copy(holder.worldToLocal(gb.getCenter(new THREE.Vector3()))); holder.add(pivot); pivot.updateMatrixWorld(true);
    groups[k].forEach(m => pivot.attach(m));
    wheels.push({ pivot, r: sz.y / 2 });
  }
  return wheels;
}
function tuneMaterials(root) {
  root.traverse(o => {
    if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
    o.material = [].concat(o.material || []).map(m => {
      if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, .4); m.depthWrite = false; }
      if (/paint/i.test(m.name) && m.isMeshStandardMaterial) {                // body paint: real clear-coat like the hero car
        const p = m.isMeshPhysicalMaterial ? m : new THREE.MeshPhysicalMaterial().copy(m); p.name = m.name;
        p.clearcoat = 1; p.clearcoatRoughness = .05; p.roughness = Math.min(p.roughness, .38); return p;
      }
      return m;
    });
    if (o.material.length === 1) o.material = o.material[0];
  });
}

const heroPose = portrait => portrait
  ? { cx: 7.2, cy: 3.0, cz: -11.0, lx: .3, ly: -1.3, lz: -.35, fov: 37 }
  : { cx: 5.0, cy: 1.4, cz: -7.3, lx: 1.15, ly: .7, lz: 1.3, fov: 32 };

export async function init({ canvas, modelUrl, onProgress }) {
  const mobile = isMobile();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x050505); scene.fog = new THREE.FogExp2(0x050505, .045);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = buildStudio();
  scene.environment = pmrem.fromScene(studio, 0.03).texture; scene.environmentIntensity = 0;
  studio.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });

  const camera = new THREE.PerspectiveCamera(30, 1, .1, 120);

  // soft backdrop that silhouettes the car at the start
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(60, 24), new THREE.MeshBasicMaterial({
    map: radial(512, [[0, 'rgba(46,48,54,1)'], [.45, 'rgba(18,19,22,1)'], [1, 'rgba(3,3,4,1)']], .78), transparent: true, opacity: 0, toneMapped: false, depthWrite: false }));
  backdrop.material.fog = false; backdrop.position.set(0, 12, 17); backdrop.rotation.y = Math.PI; scene.add(backdrop);

  // floor: dark concrete; on desktop a wet, faintly mirrored finish so lights and flames reflect
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: .92, metalness: 0, envMapIntensity: .03 });
  floorMat.envMap = scene.environment;
  if (!mobile) floorMat.alphaMap = radial(512, [[0, '#d2d2d2'], [.15, '#d2d2d2'], [.22, '#fff'], [1, '#fff']]);   // sheen only near the car, hides the mirror's edge
  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  let mirror = null;
  if (!mobile) {
    const pr = renderer.getPixelRatio();
    mirror = new Reflector(new THREE.CircleGeometry(14, 64), { textureWidth: innerWidth * pr * .5, textureHeight: innerHeight * pr * .5, color: 0x3c3c40, clipBias: .003 });
    mirror.rotation.x = -Math.PI / 2; mirror.position.y = .002; scene.add(mirror);
    floorMat.transparent = true; floor.position.y = .004;       // matte layer over the mirror → wet-concrete sheen
    floor.renderOrder = 1;
  }

  // soft contact shadow so the car is planted on the floor
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.6), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .95, depthWrite: false,
    alphaMap: radial(256, [[0, '#fff'], [.5, '#bbb'], [1, '#000']]) }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = .012; scene.add(contact);

  // key light with shadows (kept dim — the studio env does most of the work)
  const key = new THREE.DirectionalLight(0xfff2e6, 0); key.position.set(-4, 9, -5); key.target.position.set(0, 0, -.5);
  key.castShadow = true; const ss = mobile ? 1024 : 2048; key.shadow.mapSize.set(ss, ss);
  Object.assign(key.shadow.camera, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5, near: 1, far: 24 }); key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 4;
  scene.add(key, key.target);
  const rimL = new THREE.DirectionalLight(0xcfe0ff, 0); rimL.position.set(7, 3, 8); scene.add(rimL);
  // light blade: a tall, thin softbox (virtual, behind the camera) that sweeps across — evaluated analytically in the paint
  // shader as a true mirror reflection, so the streak runs along the real body curvature at zero cost
  const blade = { x: { value: 6 }, i: { value: 0 } };
  const SPARKS = 900, PUFFS = 3;
  const sparks = makeSparks(SPARKS); scene.add(sparks);
  const rigs = OUTLETS.map(o => {
    const flame = makeFlame(), flame2 = makeFlame(), flash = makeFlash(), light = new THREE.PointLight(0xff7a2a, 0, 4.5, 2);
    flash.position.copy(o.tip).addScaledVector(o.axis, .08); light.position.copy(o.tip).addScaledVector(o.axis, .45); scene.add(flame, flame2, flash, light);
    const p1 = new THREE.Vector3().crossVectors(o.axis, new THREE.Vector3(0, 1, 0)).normalize(), p2 = new THREE.Vector3().crossVectors(o.axis, p1).normalize();
    const smoke = []; for (let i = 0; i < EVENTS.length * PUFFS; i++) { const s = makeSmoke(); scene.add(s); smoke.push(s); }
    return { o, flame, flame2, flash, light, p1, p2, smoke };
  });
  const _a = new THREE.Vector3(), _s = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4(), _v = new THREE.Vector3();
  let curT = 0;
  function placeJet(mesh, o, L, W, twist) {          // cylindrical billboard along the exhaust axis; the second copy is turned for volume
    _a.copy(o.axis); _c.copy(camera.position).sub(o.tip); _s.crossVectors(_a, _c).normalize(); _z.crossVectors(_a, _s).normalize();
    if (twist) { const c = Math.cos(twist), s = Math.sin(twist); _v.copy(_s).multiplyScalar(c).addScaledVector(_z, s); _z.multiplyScalar(c).addScaledVector(_s, -s); _s.copy(_v); }
    _m.makeBasis(_a.multiplyScalar(L), _s.multiplyScalar(W), _z); _m.setPosition(o.tip); mesh.matrix.copy(_m); mesh.matrixWorldNeedsUpdate = true;
    _c.normalize(); mesh.material.uniforms.uFace.value = THREE.MathUtils.smoothstep(Math.abs(_z.dot(_c)), .15, .55);   // edge-on planes fade out
  }
  function updateFlame(t) {
    let bigMax = 0, n = 0;
    const pos = sparks.geometry.attributes.position.array, al = sparks.geometry.attributes.aA.array, sz = sparks.geometry.attributes.aS.array;
    rigs.forEach(({ o, flame, flame2, flash, light, p1, p2, smoke }, side) => {
      const f = flameAt(t, side); bigMax = Math.max(bigMax, f.big);
      const fl = f.I > 0 ? .78 + .44 * hash(Math.floor(t * 90) + side * 17) : 1, k = f.I * fl;   // violent flicker
      const on = f.I > .004; flame.visible = flame2.visible = flash.visible = on;
      light.intensity = k * 60 + f.big * 20;
      if (on) {
        const reach = 1 - Math.exp(-f.age / .022);                                     // shoots out of the pipe
        const L = (.3 + (.7 + 1.15 * f.sz) * Math.pow(Math.min(1, k), .7)) * reach, W = .16 + (.3 + .45 * f.sz) * Math.min(1, k);
        const lift = Math.min(.85, Math.max(0, (f.age - .03 - .06 * f.sz) * 4.5));      // burns out away from the outlet
        placeJet(flame, o, L, W, 0); placeJet(flame2, o, L * .92, W * .8, 1.2);
        for (const [m, sd] of [[flame, 0], [flame2, 3]]) {
          const u = m.material.uniforms; u.uI.value = k * (sd ? .7 : 1); u.uT.value = t; u.uSeed.value = (Math.floor(t * 30) * 1.37 + side * 3 + sd) % 11; u.uLift.value = lift; u.uBreak.value = Math.min(1, f.age / (.07 + .06 * f.sz));
        }
        flash.material.uniforms.uI.value = Math.pow(f.I, 1.3) * (.45 + .35 * f.sz) * (1 - lift); flash.scale.setScalar(.35 + .8 * Math.min(1, k) * (.6 + .6 * f.sz));
      }
      // sparks and smoke from every pop of this outlet
      let si = 0;
      EVENTS.forEach(([te, s, sd], ei) => {
        if (sd !== 2 && sd !== side) { si += PUFFS; return; }
        const dt = t - te;
        const count = Math.round(20 + 90 * s);
        for (let i = 0; i < count && n < SPARKS; i++) {
          const id = ei * 977 + i * 13 + side * 5003, life = .22 + .55 * hash(id + 1);
          if (dt < 0 || dt > life) continue;
          const sp = (5 + 11 * hash(id + 2)) * (.6 + .7 * s), ang = hash(id + 3) * 6.2832, cone = .08 + .32 * Math.pow(hash(id + 4), 1.6), tau = .16 + .2 * hash(id + 5);
          const dist = sp * tau * (1 - Math.exp(-dt / tau));
          _v.copy(o.axis).addScaledVector(p1, Math.cos(ang) * cone).addScaledVector(p2, Math.sin(ang) * cone).normalize();
          const j = n * 3; pos[j] = o.tip.x + _v.x * dist; pos[j + 1] = o.tip.y + _v.y * dist - 3.2 * dt * dt + .15 * dt; pos[j + 2] = o.tip.z + _v.z * dist;
          al[n] = Math.pow(1 - dt / life, 1.3) * (.6 + .4 * hash(id + 6) * (1 - dt / life)); sz[n] = .005 + .012 * Math.pow(hash(id + 7), 2); n++;
        }
        for (let pI = 0; pI < PUFFS; pI++, si++) {
          const m = smoke[si], d = dt - .03 - pI * .04, life = 1.2 + .5 * s;
          if (d < 0 || d > life || s < .3) { m.visible = false; continue; }
          const id = ei * 31 + pI * 7 + side * 101, x = d / life;
          const out = (.4 + .9 * s) * (1 - Math.exp(-d / .18)) * (.6 + .5 * hash(id));
          m.position.copy(o.tip).addScaledVector(o.axis, .15 + out).addScaledVector(p1, (hash(id + 1) - .5) * .4 * x).add(_v.set(0, .25 * d + .05 * pI, 0));
          m.quaternion.copy(camera.quaternion); m.scale.setScalar((.25 + 1.1 * Math.pow(x, .6)) * (.6 + .6 * s));
          const u = m.material.uniforms; u.uA.value = .55 * s * Math.min(1, d / .06) * Math.pow(1 - x, 1.6); u.uT.value = t; u.uSeed.value = hash(id + 2) * 10; u.uHot.value = Math.exp(-d / .08);
          m.visible = true;
        }
      });
    });
    al.fill(0, n); sparks.geometry.setDrawRange(0, n);
    sparks.geometry.attributes.position.needsUpdate = sparks.geometry.attributes.aA.needsUpdate = sparks.geometry.attributes.aS.needsUpdate = true;
    sparks.material.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    sparks.visible = n > 0;
    return bigMax;
  }

  /* ---------- the GLB ---------- */
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(modelUrl, e => e.total && onProgress?.(e.loaded / e.total));
  const car = gltf.scene; const hero = new THREE.Group(); hero.add(car); scene.add(hero);
  const tail = { uProg: { value: 0 }, uInt: { value: 0 } };
  const parts = { tail: null, exhaust: [] };
  car.traverse(o => {
    if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
    const m = o.material; if (!m) return; const n = m.name || '';
    if (/car_paint/i.test(n) && m.isMeshStandardMaterial) {            // livery / body panels: add a real clear-coat
      const p = new THREE.MeshPhysicalMaterial(); p.copy(m); p.name = m.name;
      p.clearcoat = 1; p.clearcoatRoughness = .06; p.roughness = Math.min(m.roughness, .42); p.metalness = Math.max(m.metalness, .55); p.envMapIntensity = 1.15; o.material = p;
      p.onBeforeCompile = sh => {
        sh.uniforms.uBladeX = blade.x; sh.uniforms.uBlade = blade.i;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBladeW;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvBladeW = (modelMatrix * vec4(transformed, 1.)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBladeW;uniform float uBladeX, uBlade;')
          .replace('#include <opaque_fragment>', `if (uBlade > .001) {
              vec3 V = normalize(vBladeW - cameraPosition), N = normalize(inverseTransformDirection(normal, viewMatrix)), R = reflect(V, N);
              if (R.z < -.05) {
                vec3 P = vBladeW + R * ((-6.5 - vBladeW.z) / R.z);
                float dx = (P.x - uBladeX) / .75, dy = max(abs(P.y - 1.6) - 1.6, 0.) / 1.2; float sx = exp(-dx * dx), sy = exp(-dy * dy);
                float fr = .3 + .7 * pow(1. - max(dot(-V, N), 0.), 3.);
                outgoingLight += vec3(.95, .97, 1.) * sx * sy * fr * uBlade * (1. - .5 * roughnessFactor);
              }
            }
            #include <opaque_fragment>`);
      };
      p.customProgramCacheKey = () => 'rei-paint';
    }
    if (/glassMAT_Glass1|Glass_002|Glass_004/.test(n)) {              // avoid the costly transmission pass; keep it dark & glossy
      m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, .38); m.roughness = .04; m.envMapIntensity = 1.4; m.depthWrite = false;
    }
    if (n === 'REI_RearLights') {
      parts.tail = o; m.emissiveIntensity = 1;
      m.onBeforeCompile = sh => {
        sh.uniforms.uProg = tail.uProg; sh.uniforms.uInt = tail.uInt;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWx;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWx = (modelMatrix * vec4(transformed,1.)).x;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWx;uniform float uProg;uniform float uInt;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{ float reach = uProg*1.15; float k = 1.0 - smoothstep(reach-.28, reach, abs(vWx)/.84); float l = max(max(totalEmissiveRadiance.r, totalEmissiveRadiance.g), totalEmissiveRadiance.b); l = max(l, max(diffuseColor.r - .6*(diffuseColor.g+diffuseColor.b), 0.) * .9); totalEmissiveRadiance = vec3(l, l*.045, l*.035) * k * uInt; }');
      };
      m.customProgramCacheKey = () => 'rei-tail'; m.needsUpdate = true;
    }
  });

  const heroWheels = rigWheels(hero);
  const garage = [];                     // { spec, holder, wheels, loading }
  const bmwFile = modelUrl.split('/').pop();

  // frame helpers ------------------------------------------------------------------
  const target = new THREE.Vector3(), look = new THREE.Vector3();
  const state = { cx: 0, cy: 0, cz: 0, lx: 0, ly: 0, lz: 0, fov: 30 };
  const setCam = () => { camera.position.set(state.cx, state.cy, state.cz); camera.fov = state.fov; look.set(state.lx, state.ly, state.lz); camera.lookAt(look); camera.updateProjectionMatrix(); };
  const resize = () => {
    if (heroOn) {                                     // live page: ignore the mobile toolbar showing/hiding (height-only jitter)
      if (innerWidth === VW && Math.abs(innerHeight - VH) < 160) return;
      VW = innerWidth; VH = innerHeight; base = heroPose(VW / VH < .9); driveFrame = null; laneKey = ''; snapHero(); dirty = true; return;
    }
    const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h;
    if (mirror) mirror.getRenderTarget().setSize(w * renderer.getPixelRatio() * .5, h * renderer.getPixelRatio() * .5);
    setCam();
  };
  addEventListener('resize', resize);

  /* ---------- timeline (7 s) ---------- */
  let raf = 0, tl = null, disposed = false;
  const render = () => {
    setCam(); const t = tl ? tl.time() : curT; const big = updateFlame(t);
    if (big > .02) camera.position.add(new THREE.Vector3((Math.random() - .5), (Math.random() - .5), 0).multiplyScalar(.024 * big));   // impact shake
    renderer.render(scene, camera);
  };
  const loop = () => { if (disposed || heroOn) return; render(); raf = requestAnimationFrame(loop); };

  function buildTimeline({ logo, onProgress: tick, onDone }) {
    const portrait = innerWidth / innerHeight < .9;
    const k = portrait ? 1.7 : 1;                      // pull back on narrow screens so the full rear stays in frame
    const heroP = heroPose(portrait);
    Object.assign(state, { cx: 1.2 * k, cy: 1.2, cz: -(7.6 * k), lx: 0, ly: .75, lz: -1, fov: 28 });
    renderer.toneMappingExposure = 1; scene.environmentIntensity = 0;
    const t = gsap.timeline({ paused: true, defaults: { ease: 'none' }, onUpdate: () => tick?.(t.time()), onComplete: onDone });
    blade.x.value = 5; blade.i.value = 0;
    // 0.5–2.3s: total darkness, then a single light blade sweeps across and draws the car's lines
    t.to(blade.i, { value: 1.6, duration: .3, ease: 'power1.in' }, .5)
     .to(blade.x, { value: -5, duration: 1.8, ease: 'sine.inOut' }, .5)
     .to(blade.i, { value: 0, duration: .45, ease: 'power1.out' }, 1.9)
     .to(backdrop.material, { opacity: .55, duration: 2, ease: 'power2.out' }, 1.2)
     .to(state, { cx: .9 * k, cz: -(7.0 * k), duration: 3.4, ease: 'sine.inOut' }, 0)
    // 2–3.4s: rear lights ignite from the centre outward, studio comes up underneath
     .to(tail.uInt, { value: 14, duration: 1.2, ease: 'power2.in' }, 2)
     .to(tail.uProg, { value: 1, duration: 1.4, ease: 'power1.inOut' }, 2)
     .to(scene, { environmentIntensity: 1, duration: 1.6, ease: 'power2.inOut' }, 2.2)
     .to(key, { intensity: 1.1, duration: 1.6, ease: 'power2.inOut' }, 2.2)
     .to(rimL, { intensity: .6, duration: 1.6, ease: 'power2.inOut' }, 2.2)
     .to(backdrop.material, { opacity: 1, duration: 1.4 }, 3.2)
    // 3.4–5.2s: push in low to the rear; through the backfires the camera sweeps across so each outlet is seen in profile
     .to(state, { cx: portrait ? -1.5 : -1.9, cy: portrait ? .64 : .76, cz: -(portrait ? 8.4 : 4.9), lx: 0, ly: portrait ? .6 : .68, lz: -2.3, fov: portrait ? 32 : 28, duration: 1.05, ease: 'power3.inOut' }, 3.4)
     .to(state, { cx: portrait ? 1.1 : 1.45, cy: portrait ? .66 : .8, duration: .75, ease: 'power2.inOut' }, 4.5)
    // 5.3–7s: rise and pull back into the homepage hero framing — no cut, the car stays live behind the page
     .to(state, { ...heroP, duration: 1.7, ease: 'power2.inOut' }, 5.3)
     .to(backdrop.material, { opacity: 0, duration: 1.5, ease: 'power2.inOut' }, 5.4);
    if (logo) {
      // logo forged by the big backfire: appears white-hot, cools to steel, then makes way for the page
      t.set(logo.h, { '--hot': 1 }, 0)
       .fromTo(logo.wrap, { opacity: 0 }, { opacity: 1, duration: .18, ease: 'power2.out' }, 4.78)
       .fromTo(logo.h, { letterSpacing: '.55em', filter: 'blur(6px)' }, { letterSpacing: '.4em', filter: 'blur(0px)', duration: .9, ease: 'power3.out' }, 4.78)
       .to(logo.h, { '--hot': 0, duration: 1.5, ease: 'power2.inOut' }, 4.95)
       .fromTo(logo.line, { scaleX: 0 }, { scaleX: 1, duration: 1, ease: 'power3.inOut' }, 5.05)
       .fromTo(logo.sub, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: .7, ease: 'power2.out' }, 5.35)
       .to(logo.wrap, { opacity: 0, y: -14, duration: .7, ease: 'power2.in' }, 6.15);
    }
    return t;
  }

  /* ---------- live page (after the intro) ----------
     Everything scrolls natively with the page (no fixed canvas repositioned after each scroll → no jitter):
       hero   → the parked car is rendered once into a still image that lives inside the hero section
       lane i → the WebGL canvas itself is moved into the car strip being shown; a car from the garage drives side-on
                across it, its position tied to scroll, wheels rolling
     Frames are only drawn when something changed (scroll, resize, a car still easing into place). */
  let heroOn = false, paused = false, base = null, dirty = false;
  let VW = innerWidth, VH = innerHeight, heroShot = null, laneKey = '';
  let lane = null;                                    // { lane, p, el } — the strip the canvas currently lives in
  let driveFrame = null; const laneState = {};
  const pr = () => renderer.getPixelRatio();
  function placeCar(holder, x, z, rotY) {
    holder.position.set(x, 0, z); holder.rotation.y = rotY;
    contact.position.set(x, .012, z); contact.rotation.z = rotY;
    key.position.set(x - 4, 9, z - 5); key.target.position.set(x, 0, z - .5); key.target.updateMatrixWorld();
  }
  function showOnly(h) { hero.visible = h === hero; garage.forEach(g => g.holder && (g.holder.visible = g.holder === h)); contact.visible = !!h; }
  // render the hero framing once (full viewport) and copy it into the hero's own 2D canvas
  function snapHero() {
    if (!heroShot) return;
    renderer.setSize(VW, VH, false); camera.clearViewOffset(); camera.aspect = VW / VH;
    if (mirror) mirror.getRenderTarget().setSize(VW * pr() * .5, VH * pr() * .5);
    showOnly(hero); placeCar(hero, 0, 0, 0); heroWheels.forEach(w => (w.pivot.rotation.x = 0)); scene.fog.density = .045;
    Object.assign(state, base); setCam(); renderer.render(scene, camera);
    heroShot.width = renderer.domElement.width; heroShot.height = renderer.domElement.height;
    heroShot.style.height = VH + 'px'; heroShot.getContext('2d').drawImage(renderer.domElement, 0, 0);
    laneKey = '';
  }
  // side-on tracking shot: camera on the car's +X side, car travels along Z (screen-horizontal)
  function driveSetup() {
    const portrait = VW / VH < .9, fov = portrait ? 34 : 26, t = Math.tan(fov * Math.PI / 360), asp = VW / VH;
    const D = Math.max(10, (portrait ? 2.9 : 3.8) / (t * asp)), halfW = D * t * asp;
    return { fov, D, edge: (halfW + 3) / .8 };
  }
  // returns true while the car is still easing toward its scroll position
  function laneSetup(r) {
    const g = garage[r.lane % Math.max(1, garage.length)]; if (!g) { showOnly(null); return false; }
    if (!g.holder) { loadCar(g).then(() => (dirty = true)); showOnly(null); return false; }
    const f = driveFrame ||= driveSetup();
    const st = laneState[r.lane] ||= { p: r.p, z: null, ang: 0 };
    if (Math.abs(r.p - st.p) > .6) st.p = r.p;
    st.p += (r.p - st.p) * .18; const moving = Math.abs(r.p - st.p) > .0004; if (!moving) st.p = r.p;
    const x = st.p * 2 - 1, k = .55 * x + .45 * x * x * x;       // eases through the middle of the strip
    const dir = r.lane % 2 ? -1 : 1;                                 // alternate left→right / right→left
    const z = -dir * k * f.edge, rotY = dir > 0 ? Math.PI : 0;       // screen-right = -Z from this side; nose leads
    if (st.z !== null) st.ang += (z - st.z) * (rotY ? -1 : 1);       // distance rolled forward
    st.z = z;
    showOnly(g.holder); placeCar(g.holder, 0, z, rotY); scene.fog.density = .045 * Math.min(1, 10 / f.D);
    g.wheels.forEach(w => (w.pivot.rotation.x = st.ang / w.r));
    state.cx = f.D; state.cy = .95; state.cz = z * .2; state.lx = 0; state.ly = .42; state.lz = z * .2; state.fov = f.fov;
    return moving;
  }
  function drawLane() {
    const el = lane.el, cv = renderer.domElement;
    if (cv.parentNode !== el) { el.appendChild(cv); cv.style.opacity = 1; laneKey = ''; }
    const h = Math.max(1, el.offsetHeight), key2 = VW + 'x' + h + 'x' + VH;
    if (key2 !== laneKey) {
      laneKey = key2; renderer.setSize(VW, h, false); camera.aspect = VW / VH;
      if (mirror) mirror.getRenderTarget().setSize(VW * pr() * .5, h * pr() * .5);
    }
    const again = laneSetup(lane);
    // same framing as a full-screen shot, cropped to the strip around the screen centre → the car sits mid-strip
    setCam(); camera.setViewOffset(VW, VH, 0, VH / 2 - h / 2, VW, h);
    renderer.render(scene, camera);
    return again;
  }
  function liveLoop() {
    if (disposed || !heroOn) return; raf = requestAnimationFrame(liveLoop);
    if (paused || !dirty || !lane) return; dirty = false;
    if (drawLane()) dirty = true;
  }
  function enterHero() {
    if (heroOn || disposed) return; heroOn = true; VW = innerWidth; VH = innerHeight; base = heroPose(VW / VH < .9); Object.assign(state, base);
    tail.uInt.value = 14; tail.uProg.value = 1; scene.environmentIntensity = 1; key.intensity = 1.1; rimL.intensity = .6; backdrop.material.opacity = 0; blade.i.value = 0;
    rigs.forEach(r => { r.light.intensity = 0; r.flame.visible = r.flame2.visible = r.flash.visible = false; r.smoke.forEach(m => m.visible = false); }); sparks.visible = false;     // no flames outside the intro
    setCam(); renderer.render(scene, camera);
    cancelAnimationFrame(raf); raf = requestAnimationFrame(liveLoop);
  }
  // garage: GLBs listed in assets/models/garage.json; the intro's BMW is reused, anything else loads when its window approaches
  async function loadCar(g) {
    if (g.holder || g.loading) return g.loading; const base = modelUrl.slice(0, modelUrl.lastIndexOf('/') + 1);
    g.loading = (async () => {
      if (g.spec.file === bmwFile) { g.holder = hero; g.wheels = heroWheels; return; }
      try {
        const gl = await loader.loadAsync(base + g.spec.file); tuneMaterials(gl.scene);
        const h = fitCar(gl.scene, g.spec); h.visible = false; scene.add(h); g.wheels = rigWheels(h); g.holder = h;
        renderer.compile(scene, camera);
      } catch (e) { console.warn('garage: could not load', g.spec.file, e); g.holder = hero; g.wheels = heroWheels; }
    })();
    return g.loading;
  }

  const audio = createAudio();
  resize();
  render();   // compile shaders / upload textures before the show starts
  return {
    parts, scene, camera, renderer, audio, state, render,
    play(opts) { tl = buildTimeline(opts); loop(); tl.play(0); return tl; },
    enterHero, heroPose,
    setGarage(list) { garage.length = 0; list.forEach(spec => garage.push({ spec })); },
    preload(i) { const g = garage[i % Math.max(1, garage.length)]; if (g) loadCar(g); },
    // move the hero still into the page (call once the intro is over)
    mountHero(cv) { heroShot = cv; snapHero(); },
    setLane(l) { lane = l; if (l) dirty = true; },
    setPaused(p) { paused = p; dirty = true; },
    seek(time, opts) { if (!tl) { tl = buildTimeline(opts || {}); } tl.pause(); tl.time(time); render(); },
    pick(px, py) { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, -(py / innerHeight) * 2 + 1), camera); const h = rc.intersectObjects(car.children.length ? [car] : [], true)[0]; return h && { p: h.point.toArray().map(v => +v.toFixed(3)), mat: h.object.material.name }; },
    skip() { if (tl) { tl.progress(1); } enterHero(); },
    stop() { tl?.kill(); audio.stop(); },
    stopAudio() { audio.mute(); audio.stop(); },
    dispose() {
      disposed = true; heroOn = false; audio.dispose(); cancelAnimationFrame(raf); removeEventListener('resize', resize); tl?.kill();
      scene.traverse(o => { o.geometry?.dispose(); const ms = [].concat(o.material || []); ms.forEach(m => { Object.values(m).forEach(v => v?.isTexture && v.dispose()); m.dispose(); }); });
      scene.environment?.dispose(); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss();
    }
  };
}
