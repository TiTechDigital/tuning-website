// REI TUNING — cinematic 3D intro. Uses the supplied BMW M4 GT3 GLB unchanged (geometry/UVs/textures);
// only material parameters are tuned at runtime and the rear-light cluster gets a progressive emissive reveal.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { gsap } from 'gsap';
import { createAudio } from './audio.js';

const isMobile = () => matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 600;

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
  const tailSpill = { intensity: 0 };  // (no physical light: the cluster's own emissive does the work)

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
  const render = () => { setCam(); renderer.render(scene, camera); };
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
    // 3.5–5s: push in toward the rear, low, to the exhaust
     .to(state, { cx: portrait ? -.85 : -1.15, cy: portrait ? .62 : .74, cz: -(portrait ? 7.4 : 4.6), lx: portrait ? -.5 : -.3, ly: portrait ? .52 : .68, lz: -2.3, fov: portrait ? 32 : 26, duration: 1.5, ease: 'power3.inOut' }, 3.5)
    // 5–7s: settle + hand over to the page
     .to(state, { cx: portrait ? -.7 : -.95, cy: portrait ? .6 : .72, cz: -(portrait ? 7.0 : 4.4), duration: 2, ease: 'sine.out' }, 5);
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
    parts, scene, camera, renderer, audio,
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
