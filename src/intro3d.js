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
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n2(p);p=p*2.1+vec2(3.1,1.7);a*=.5;}return v;}
vec3 ramp(float t){ vec3 c=mix(vec3(0.),vec3(.35,.03,0.),smoothstep(0.,.2,t));
  c=mix(c,vec3(1.,.32,.03),smoothstep(.15,.45,t)); c=mix(c,vec3(1.,.72,.22),smoothstep(.4,.72,t)); return mix(c,vec3(1.,.95,.8),smoothstep(.7,1.,t)); }`;
function makeFlame() {
  const geo = new THREE.PlaneGeometry(1, 1); geo.translate(.5, 0, 0);                      // root at origin, +X = flame axis
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide,
    uniforms: { uI: { value: 0 }, uT: { value: 0 }, uSeed: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `precision highp float;varying vec2 vUv;uniform float uI,uT,uSeed;${FLAME_GLSL}
      void main(){
        float u=vUv.x, v=vUv.y*2.-1.;
        float wp=(.10+.62*pow(u,.75))*(1.-smoothstep(.55,1.,u));                     // blooms then pinches off
        vec2 q=vec2(u*3.2-uT*11., v*2.3+uSeed);
        float n=fbm(q+fbm(q*1.4+uT*2.)*.9);
        float d=abs(v)/max(wp,.001)+(n-.5)*.9*u;
        float body=smoothstep(1.,.15,d)*pow(1.-u,1.25)*smoothstep(0.,.03,u);
        float heat=clamp(body*(.55+.9*n)*(.35+.9*uI)*1.15,0.,1.);
        vec3 col=ramp(heat);
        col=mix(col,vec3(.35,.5,1.),smoothstep(.2,0.,u)*.55*uI);                   // blue base of a backfire
        gl_FragColor=vec4(col,clamp(heat*1.4,0.,1.)*clamp(uI*1.6,0.,1.));
      }`
  });
  const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = 10; return m;
}
function makeFlash() {          // initial detonation bloom right at the outlet
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    uniforms: { uI: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.);mv.xy+=position.xy*modelMatrix[0].x;gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'precision highp float;varying vec2 vUv;uniform float uI;void main(){float r=length(vUv-.5)*2.;float a=exp(-r*r*5.5)*uI;gl_FragColor=vec4(vec3(1.,.62,.25)*a*1.1+vec3(.5,.6,1.)*exp(-r*r*40.)*uI*.5,clamp(a,0.,1.));}'
  })); m.renderOrder = 11; return m;
}
// flame envelope for one outlet as a pure function of timeline time (deterministic → seekable)
function flameAt(t, side) {
  let I = 0, big = 0;
  for (const [te, sz, sd] of EVENTS) {
    if (sd !== 2 && sd !== side) continue;
    const dt = t - te; if (dt < 0) continue;
    const tau = .05 + .17 * sz, v = Math.min(1, dt / .022) * Math.exp(-dt / tau) * (.45 + .75 * sz) * (sd === 2 ? 1 : 1);
    I = Math.max(I, v); if (sz > .9) big = Math.max(big, Math.exp(-dt / .22));
  }
  return { I, big };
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
  const rigs = OUTLETS.map(o => {
    const flame = makeFlame(), flash = makeFlash(), light = new THREE.PointLight(0xff8a3c, 0, 8, 2);
    flash.position.copy(o.tip).addScaledVector(o.axis, .1); light.position.copy(o.tip).addScaledVector(o.axis, .35); scene.add(flame, flash, light);
    return { o, flame, flash, light };
  });
  const _a = new THREE.Vector3(), _s = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4();
  let curT = 0;
  function updateFlame(t) {
    let bigMax = 0;
    rigs.forEach(({ o, flame, flash, light }, side) => {
      const { I, big } = flameAt(t, side); bigMax = Math.max(bigMax, big);
      const fl = I > 0 ? .86 + .28 * Math.random() : 1, k = I * fl;
      flame.visible = flash.visible = I > .004; light.intensity = k * 44;
      if (!flame.visible) return;
      // cylindrical billboard: long axis = exhaust direction, face rotates around it toward the camera
      _a.copy(o.axis); _c.copy(camera.position).sub(o.tip); _s.crossVectors(_a, _c).normalize(); _z.crossVectors(_a, _s).normalize();
      const L = .3 + 1.2 * Math.pow(Math.min(1, k), .85), W = .2 + .45 * Math.min(1, k);
      _m.makeBasis(_a.multiplyScalar(L), _s.multiplyScalar(W), _z); _m.setPosition(o.tip); flame.matrix.copy(_m); flame.matrixWorldNeedsUpdate = true;
      flame.material.uniforms.uI.value = k; flame.material.uniforms.uT.value = t; flame.material.uniforms.uSeed.value = (Math.floor(t * 40) + side * 3) % 7;
      flash.material.uniforms.uI.value = Math.pow(I, 1.4) * .55; flash.scale.setScalar(.3 + .5 * Math.min(1, k));
    });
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
    if (big > .02) camera.position.add(new THREE.Vector3((Math.random() - .5), (Math.random() - .5), 0).multiplyScalar(.012 * big));   // tiny impact shake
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
    rigs.forEach(r => { r.light.intensity = 0; r.flame.visible = r.flash.visible = false; });     // no flames outside the intro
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
