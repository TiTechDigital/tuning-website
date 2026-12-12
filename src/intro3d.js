// REI TUNING — cinematic 3D intro. Uses the supplied BMW M4 GT3 GLB unchanged (geometry/UVs/textures);
// only material parameters are tuned at runtime and the rear-light cluster gets a progressive emissive reveal.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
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

export async function init({ canvas, modelUrl, onProgress }) {
  const mobile = isMobile();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x020203); scene.fog = new THREE.FogExp2(0x020203, .045);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = buildStudio();
  scene.environment = pmrem.fromScene(studio, 0.03).texture; scene.environmentIntensity = 0;
  studio.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });

  const camera = new THREE.PerspectiveCamera(30, 1, .1, 120);

  // soft backdrop that silhouettes the car at the start
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(60, 24), new THREE.MeshBasicMaterial({
    map: radial(512, [[0, 'rgba(46,48,54,1)'], [.45, 'rgba(18,19,22,1)'], [1, 'rgba(3,3,4,1)']], .78), transparent: true, opacity: 0, toneMapped: false, depthWrite: false }));
  backdrop.material.fog = false; backdrop.position.set(0, 12, 17); backdrop.rotation.y = Math.PI; scene.add(backdrop);

  // floor: dark polished concrete, fades into black at the edges
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: .92, metalness: 0, envMapIntensity: .03 });
  floorMat.envMap = scene.environment;   // own env slot so it can be dimmed independently of the car
  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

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
  const car = gltf.scene; scene.add(car);
  const tail = { uProg: { value: 0 }, uInt: { value: 0 } };
  const parts = { tail: null, exhaust: [] };
  car.traverse(o => {
    if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
    const m = o.material; if (!m) return; const n = m.name || '';
    if (/car_paint/i.test(n) && m.isMeshStandardMaterial) {            // livery / body panels: add a real clear-coat
      const p = new THREE.MeshPhysicalMaterial(); p.copy(m); p.name = m.name;
      p.clearcoat = 1; p.clearcoatRoughness = .06; p.roughness = Math.min(m.roughness, .42); p.metalness = Math.max(m.metalness, .55); p.envMapIntensity = 1.15; o.material = p;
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

  // frame helpers ------------------------------------------------------------------
  const target = new THREE.Vector3(), look = new THREE.Vector3();
  const state = { cx: 0, cy: 0, cz: 0, lx: 0, ly: 0, lz: 0, fov: 30 };
  const setCam = () => { camera.position.set(state.cx, state.cy, state.cz); camera.fov = state.fov; look.set(state.lx, state.ly, state.lz); camera.lookAt(look); camera.updateProjectionMatrix(); };
  const resize = () => {
    const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; setCam();
  };
  addEventListener('resize', resize);

  /* ---------- timeline (7 s) ---------- */
  let raf = 0, tl = null, disposed = false;
  const render = () => {
    setCam(); const t = tl ? tl.time() : curT; const big = updateFlame(t);
    if (big > .02) camera.position.add(new THREE.Vector3((Math.random() - .5), (Math.random() - .5), 0).multiplyScalar(.012 * big));   // tiny impact shake
    renderer.render(scene, camera);
  };
  const loop = () => { if (disposed) return; render(); raf = requestAnimationFrame(loop); };

  function buildTimeline({ logo, onProgress: tick, onDone }) {
    const portrait = innerWidth / innerHeight < .9;
    const k = portrait ? 1.7 : 1;                      // pull back on narrow screens so the full rear stays in frame
    Object.assign(state, { cx: 1.8 * k, cy: 1.55, cz: -(8.6 * k), lx: 0, ly: .8, lz: -1, fov: 28 });
    const t = gsap.timeline({ paused: true, defaults: { ease: 'none' }, onUpdate: () => tick?.(t.time()), onComplete: onDone });
    // 0–2s: out of the dark — only the backdrop glows, the car is a silhouette; studio light fades in after
    t.to(renderer, { toneMappingExposure: 1, duration: 2.4, ease: 'power2.inOut' }, 0)
     .to(backdrop.material, { opacity: 1, duration: 2.2, ease: 'power2.out' }, 0)
     .to(scene, { environmentIntensity: 1, duration: 1.8, ease: 'power2.inOut' }, 1.5)
     .to(key, { intensity: 1.1, duration: 1.8, ease: 'power2.inOut' }, 1.5)
     .to(rimL, { intensity: .6, duration: 1.8, ease: 'power2.inOut' }, 1.5)
     .to(state, { cx: 1.4 * k, cz: -(7.8 * k), duration: 3.5, ease: 'sine.inOut' }, 0)         // slow drift
    // 2–3.5s: rear lights ignite from the centre outward
     .to(tail.uInt, { value: 14, duration: 1.2, ease: 'power2.in' }, 2)
     .to(tail.uProg, { value: 1, duration: 1.5, ease: 'power1.inOut' }, 2)
    // 3.5–5s: push in low toward the rear; through the backfires the camera sweeps across so each outlet is seen in profile
     .to(state, { cx: portrait ? -1.5 : -1.9, cy: portrait ? .64 : .76, cz: -(portrait ? 8.4 : 4.9), lx: 0, ly: portrait ? .6 : .68, lz: -2.3, fov: portrait ? 32 : 28, duration: .95, ease: 'power3.inOut' }, 3.5)
     .to(state, { cx: portrait ? 1.1 : 1.45, cy: portrait ? .66 : .8, duration: .75, ease: 'power2.inOut' }, 4.5)
    // 5–7s: settle + hand over to the page
     .to(state, { cx: portrait ? .7 : .9, cz: -(portrait ? 8.2 : 4.8), duration: 1.6, ease: 'sine.out' }, 5.4);
    if (logo) {
      t.fromTo(logo.wrap, { opacity: 0 }, { opacity: 1, duration: .9, ease: 'power2.out' }, 5)
       .fromTo(logo.h, { letterSpacing: '.7em', filter: 'blur(10px)', y: 6 }, { letterSpacing: '.4em', filter: 'blur(0px)', y: 0, duration: 1.3, ease: 'power3.out' }, 5)
       .fromTo(logo.line, { scaleX: 0 }, { scaleX: 1, duration: 1.1, ease: 'power3.inOut' }, 5.25)
       .fromTo(logo.sub, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: .8, ease: 'power2.out' }, 5.55);
    }
    return t;
  }

  const audio = createAudio();
  resize();
  render();   // compile shaders / upload textures before the show starts
  return {
    parts, scene, camera, renderer, audio, state, render,
    play(opts) { tl = buildTimeline(opts); loop(); tl.play(0); return tl; },
    seek(time, opts) { if (!tl) { tl = buildTimeline(opts || {}); } tl.pause(); tl.time(time); render(); },
    pick(px, py) { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, -(py / innerHeight) * 2 + 1), camera); const h = rc.intersectObjects(car.children.length ? [car] : [], true)[0]; return h && { p: h.point.toArray().map(v => +v.toFixed(3)), mat: h.object.material.name }; },
    skip() { tl?.progress(1); },
    stop() { tl?.kill(); audio.stop(); },
    dispose() {
      disposed = true; audio.dispose(); cancelAnimationFrame(raf); removeEventListener('resize', resize); tl?.kill();
      scene.traverse(o => { o.geometry?.dispose(); const ms = [].concat(o.material || []); ms.forEach(m => { Object.values(m).forEach(v => v?.isTexture && v.dispose()); m.dispose(); }); });
      scene.environment?.dispose(); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss();
    }
  };
}
