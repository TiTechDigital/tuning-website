(() => {
  const $ = id => document.getElementById(id);
  const intro = $('intro'), gate = $('gate'), scene = $('scene'), hud = $('hud');
  const title = $('title'), flash = $('flash'), cv = $('fx'), ctx = cv.getContext('2d'), glc = $('gl');
  const rpmNum = $('rpmNum'), rpmBar = $('rpmBar'), hudState = $('hudState');
  const tl = ['tlL', 'tlR', 'tlC'].map($), glow = $('tailGlow');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let skipped = false, finished = false, actx = null, master, dry, eng = null, started = false;

  // film grain texture
  (() => {
    const g = document.createElement('canvas'); g.width = g.height = 128; const x = g.getContext('2d'), d = x.createImageData(128, 128);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0); intro.style.setProperty('--grain', `url(${g.toDataURL()})`);
  })();

  /* ================= WEBGL FIRE ================= */
  let W, H, DPR, gl, prog, U = {};
  const FS = `precision highp float;
uniform vec2 uRes;uniform float uT;uniform vec2 uP0;uniform vec2 uP1;uniform float uI0;uniform float uI1;uniform float uS;uniform float uAb;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<6;i++){v+=a*noise(p);p=p*2.07+vec2(1.7,9.2);a*=.5;}return v;}
vec3 ramp(float t){
 vec3 c=mix(vec3(0.),vec3(.38,.02,0.),smoothstep(0.,.22,t));
 c=mix(c,vec3(1.,.30,.02),smoothstep(.18,.48,t));
 c=mix(c,vec3(1.,.74,.20),smoothstep(.42,.74,t));
 c=mix(c,vec3(1.,.96,.82),smoothstep(.72,1.,t));
 return c;}
vec3 flame(vec2 frag,vec2 pos,float I,float seed){
 if(I<.004) return vec3(0.);
 vec2 d=(frag-pos)/uS; vec2 q=vec2(d.x,-d.y);          // q.y>0 : down / toward viewer
 float len=.30+I*.85;
 float along=q.y/len;
 float w=(.14+.75*clamp(along,0.,1.2))*(.5+I*.45);
 // turbulence advects away from nozzle
 vec2 np=vec2(q.x*2.6+seed,q.y*2.2-uT*7.);
 float n=fbm(np+fbm(np*1.3+uT*1.7)*1.1);
 float edge=1.-abs(q.x)/w;
 float core=clamp(1.-along,0.,1.)*clamp(edge,0.,1.);
 core=pow(core,1.15)*smoothstep(-.15,.02,q.y+.12);
 float heat=core*(.25+1.3*n)*(.4+.55*I);
 heat=smoothstep(.08,1.0,heat*1.05);
 vec3 col=ramp(heat)*heat*2.1;
 // blue-white detonation flash at the nozzle
 float r=length(d);
 col+=vec3(.55,.7,1.)*exp(-r*r*160.)*I*.55;
 col+=vec3(1.,.9,.7)*exp(-r*r*30.)*I*.35;
 // light bloom
 col+=vec3(1.,.42,.1)*exp(-r*1.5)*I*.30;
 // sparks-ish speckle
 float sp=step(.985,noise(q*40.+vec2(seed,uT*20.)))*smoothstep(.2,.9,heat+.2)*I;
 col+=vec3(1.,.7,.2)*sp*.8;
 // anamorphic streak (cinematic)
 float st=exp(-abs(d.y)*16.)*exp(-abs(d.x)*.55)*smoothstep(.55,1.3,I);
 col+=vec3(.4,.62,1.)*st*.55*I;
 return col;}
void main(){
 vec2 f=gl_FragCoord.xy; vec3 c=vec3(0.);
 // chromatic aberration on big hits
 vec2 off=vec2(uAb*6.,0.);
 for(int k=0;k<3;k++){
   vec2 ff=f+off*(float(k)-1.);
   vec3 s=flame(ff,uP0,uI0,3.1)+flame(ff,uP1,uI1,11.7);
   c[k]=k==0?s.r:(k==1?s.g:s.b);
 }
 gl_FragColor=vec4(c,1.);}`;
  function initGL() {
    gl = glc.getContext('webgl', { premultipliedAlpha: false, antialias: false });
    if (!gl) return false;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(o)); return null; } return o; };
    const v = sh(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'), f = sh(gl.FRAGMENT_SHADER, FS);
    if (!v || !f) return false;
    prog = gl.createProgram(); gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog); gl.useProgram(prog);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ['uRes', 'uT', 'uP0', 'uP1', 'uI0', 'uI1', 'uS', 'uAb'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
    return true;
  }
  const hasGL = initGL();
  const resize = () => {
    DPR = Math.min(devicePixelRatio || 1, 1.5);
    W = cv.width = glc.width = Math.floor(innerWidth * DPR); H = cv.height = glc.height = Math.floor(innerHeight * DPR);
    if (gl) gl.viewport(0, 0, W, H);
  };
  addEventListener('resize', resize); resize();

  /* ---------- state ---------- */
  const I = [0, 0], decay = [9, 9];
  let ts = 1, fireT = 0, ab = 0, lit = 0;            // ts = time scale (slow-mo)
  let zoom = .9, zoomTarget = .9, shakeAmp = 0, rumble = 0, last = performance.now(), raf, fade = 1;
  const parts = [];
  const tips = () => ['tipL', 'tipR'].map(id => { const r = $(id).getBoundingClientRect(); return { x: (r.left + r.width / 2) * DPR, y: (r.top + r.height / 2) * DPR, s: r.width * DPR }; });

  function burst(size = 1, which = null) {
    const t = tips();
    t.forEach((e, k) => {
      if (which !== null && which !== k) return;
      I[k] = Math.max(I[k], size * (.85 + Math.random() * .3)); decay[k] = size > 1 ? 4.2 : 11 - size * 3;
      const n = Math.floor(10 + 38 * size);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = (3 + Math.random() * 15) * DPR * Math.min(size, 1.6);
        parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp * 1.1, vy: Math.sin(a) * sp * .7 + 1.5 * DPR, life: 1, decay: .012 + Math.random() * .02, r: (.8 + Math.random() * 1.6) * DPR });
      }
    });
  }

  function frame(now) {
    const dtr = Math.min(.05, (now - last) / 1000); last = now; const dt = dtr * ts;
    fireT += dt;
    for (let k = 0; k < 2; k++) I[k] *= Math.exp(-decay[k] * dt);
    ab *= Math.exp(-5 * dtr); shakeAmp *= Math.exp(-4 * dtr);
    lit = Math.max(lit * Math.exp(-6 * dtr), (I[0] + I[1]) / 2);
    // GL
    if (hasGL) {
      const t = tips(); gl.uniform2f(U.uRes, W, H); gl.uniform1f(U.uT, fireT);
      gl.uniform2f(U.uP0, t[0].x, H - t[0].y); gl.uniform2f(U.uP1, t[1].x, H - t[1].y);
      gl.uniform1f(U.uI0, I[0]); gl.uniform1f(U.uI1, I[1]); gl.uniform1f(U.uS, H * .17); gl.uniform1f(U.uAb, ab);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // sparks
    ctx.clearRect(0, 0, W, H); ctx.lineCap = 'round';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.x += p.vx * ts; p.y += p.vy * ts; p.vy += .3 * DPR * ts; p.vx *= .985; p.life -= p.decay * ts;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      ctx.strokeStyle = `rgba(255,${Math.floor(190 * p.life + 40)},${Math.floor(80 * p.life)},${Math.min(1, p.life * 1.4)})`;
      ctx.lineWidth = p.r; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); ctx.stroke();
    }
    // camera: dolly + engine rumble + impact shake
    zoom += (zoomTarget - zoom) * Math.min(1, dtr * 1.1);
    const sx = (Math.random() - .5) * (rumble + shakeAmp * 14), sy = (Math.random() - .5) * (rumble + shakeAmp * 14);
    scene.style.transform = `translate(calc(-50% + ${sx}px),${sy}px) scale(${zoom})`;
    scene.style.filter = `brightness(${1 + lit * .8}) saturate(${1 + lit * .3})`;
    glow.style.opacity = Math.min(1, +glow.classList.contains('on') * .6 + lit);
    raf = requestAnimationFrame(frame);
  }

  /* ================= AUDIO ================= */
  function noiseBuf(d = 1) { const b = actx.createBuffer(1, actx.sampleRate * d, actx.sampleRate), c = b.getChannelData(0); for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1; return b; }
  function initAudio() {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); master.gain.value = .85;
      dry = actx.createBiquadFilter(); dry.type = 'lowpass'; dry.frequency.value = 20000;
      const comp = actx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
      // generated concrete-garage reverb
      const len = actx.sampleRate * 2.4, ir = actx.createBuffer(2, len, actx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
      const conv = actx.createConvolver(); conv.buffer = ir; const wet = actx.createGain(); wet.gain.value = .32;
      master.connect(dry); master.connect(conv); conv.connect(wet); wet.connect(dry); dry.connect(comp); comp.connect(actx.destination);
    } catch (e) { actx = null; }
  }
  const driveCurve = k => { const c = new Float32Array(512); for (let i = 0; i < 512; i++) { const x = i / 256 - 1; c[i] = Math.tanh(x * k); } return c; };
  function startEngine() {
    if (!actx) return; const t = actx.currentTime;
    const out = actx.createGain(); out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(.62, t + .5);
    const mk = (type, g) => { const o = actx.createOscillator(); o.type = type; const gn = actx.createGain(); gn.gain.value = g; o.connect(gn); o.start(); return { o, gn }; };
    const saw = mk('sawtooth', .38), sq = mk('square', .22), sub = mk('sine', .75), saw2 = mk('sawtooth', .18);
    const nz = actx.createBufferSource(); nz.buffer = noiseBuf(2); nz.loop = true;
    const nbp = actx.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.value = 400; nbp.Q.value = .8; const ng = actx.createGain(); ng.gain.value = .12;
    nz.connect(nbp); nbp.connect(ng); nz.start();
    const mix = actx.createGain(); [saw, sq, sub, saw2].forEach(x => x.gn.connect(mix)); ng.connect(mix);
    const sh = actx.createWaveShaper(); sh.curve = driveCurve(3.2); sh.oversample = '2x';
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5;
    const f1 = actx.createBiquadFilter(); f1.type = 'peaking'; f1.frequency.value = 110; f1.gain.value = 9; f1.Q.value = 1.2;   // block / chest
    const f2 = actx.createBiquadFilter(); f2.type = 'peaking'; f2.frequency.value = 520; f2.gain.value = 5; f2.Q.value = 1.5;   // exhaust tone
    mix.connect(sh); sh.connect(lp); lp.connect(f1); f1.connect(f2); f2.connect(out); out.connect(master);
    const jit = setInterval(() => { [saw, sq, saw2].forEach(x => x.o.detune.value = (Math.random() - .5) * 38); nbp.frequency.value = 300 + Math.random() * 300; }, 38);
    eng = { saw, sq, sub, saw2, lp, nbp, out, jit };
  }
  function setRPM(rpm, ramp = .15) {
    rpmNum.textContent = Math.round(rpm / 10) * 10; rpmBar.style.width = Math.min(100, rpm / 80) + '%';
    rumble = 1 + Math.max(0, rpm - 800) / 2500;
    if (!eng) return; const t = actx.currentTime, f = rpm / 60 * 4;  // V8 firing frequency
    const s = (o, v) => o.frequency.linearRampToValueAtTime(v, t + ramp);
    s(eng.saw.o, f); s(eng.sq.o, f / 2); s(eng.sub.o, f / 2); s(eng.saw2.o, f * 1.5);
    eng.lp.frequency.linearRampToValueAtTime(380 + rpm * .75, t + ramp);
    eng.out.gain.linearRampToValueAtTime(.5 + Math.min(.4, rpm / 14000), t + ramp);
  }
  function stopEngine(fade = .5) {
    if (!eng) return; const e = eng; eng = null; const t = actx.currentTime; clearInterval(e.jit);
    e.out.gain.cancelScheduledValues(t); e.out.gain.setValueAtTime(e.out.gain.value, t); e.out.gain.exponentialRampToValueAtTime(.0001, t + fade);
    setTimeout(() => [e.saw, e.sq, e.sub, e.saw2].forEach(x => { try { x.o.stop(); } catch (_) {} }), fade * 1000 + 80);
  }
  function crank() {
    if (!actx) return; const t = actx.currentTime;
    for (let i = 0; i < 7; i++) {   // starter motor chugs
      const tt = t + i * .13, o = actx.createOscillator(), g = actx.createGain(), lp = actx.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = 26 + i * 1.5; lp.type = 'lowpass'; lp.frequency.value = 220;
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(.5, tt + .02); g.gain.exponentialRampToValueAtTime(.001, tt + .12);
      o.connect(lp); lp.connect(g); g.connect(master); o.start(tt); o.stop(tt + .14);
    }
    const w = actx.createOscillator(), wg = actx.createGain(); w.type = 'triangle'; w.frequency.setValueAtTime(380, t); w.frequency.linearRampToValueAtTime(620, t + .9);
    wg.gain.setValueAtTime(.035, t); wg.gain.linearRampToValueAtTime(0, t + .95); w.connect(wg); wg.connect(master); w.start(t); w.stop(t + 1);
  }
  function tick(vol = .4, lowHz = 6000) {   // tiny sharp crackle
    if (!actx) return; const t = actx.currentTime, n = actx.createBufferSource(); n.buffer = noiseBuf(.05);
    const hp = actx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 900 + Math.random() * lowHz; hp.Q.value = .7;
    const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .012 + Math.random() * .03);
    n.connect(hp); hp.connect(g); g.connect(master); n.start(t);
  }
  function pop(size = 1) {
    if (!actx) return; const t = actx.currentTime;
    const n = actx.createBufferSource(); n.buffer = noiseBuf(.8);
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(3000 + 5000 * size, t); lp.frequency.exponentialRampToValueAtTime(140, t + .2 + .5 * size);
    const g = actx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(Math.min(1, .5 + size * .5), t + .002); g.gain.exponentialRampToValueAtTime(.001, t + .1 + .6 * size);
    n.connect(lp); lp.connect(g); g.connect(master); n.start(t);
    const o = actx.createOscillator(), og = actx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(150 - 50 * size, t); o.frequency.exponentialRampToValueAtTime(32, t + .22);
    og.gain.setValueAtTime(.35 + .8 * size, t); og.gain.exponentialRampToValueAtTime(.001, t + .38); o.connect(og); og.connect(master); o.start(t); o.stop(t + .4);
    for (let i = 0; i < 3 + size * 4; i++) setTimeout(() => tick(.2 * size + .1), Math.random() * 60);
  }
  function bang() {   // the big one + ear ring + muffled recovery
    pop(1.6); setTimeout(() => pop(1.1), 90);
    if (!actx) return; const t = actx.currentTime;
    const o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(22, t + .9);
    g.gain.setValueAtTime(1.2, t); g.gain.exponentialRampToValueAtTime(.001, t + 1.2); o.connect(g); g.connect(master); o.start(t); o.stop(t + 1.3);
    const r = actx.createOscillator(), rg = actx.createGain(); r.type = 'sine'; r.frequency.value = 6200; rg.gain.setValueAtTime(.0001, t + .05); rg.gain.linearRampToValueAtTime(.05, t + .15); rg.gain.exponentialRampToValueAtTime(.0001, t + 2.6);
    r.connect(rg); rg.connect(actx.destination); r.start(t); r.stop(t + 2.7);
    dry.frequency.cancelScheduledValues(t); dry.frequency.setValueAtTime(500, t + .02); dry.frequency.exponentialRampToValueAtTime(20000, t + 3);
  }

  /* ================= VISUAL HELPERS ================= */
  const lights = on => { tl.forEach(e => e.classList.toggle('on', on)); glow.classList.toggle('on', on); intro.style.setProperty('--glow', on ? .35 : 0); };
  const doFlash = o => { flash.style.transition = 'none'; flash.style.opacity = o; requestAnimationFrame(() => { flash.style.transition = 'opacity .7s ease-out'; flash.style.opacity = 0; }); };
  async function slowmo(to, hold, back) {
    ts = to; await sleep(hold);
    const s = performance.now(); await new Promise(res => { const st = () => { const p = Math.min(1, (performance.now() - s) / back); ts = to + (1 - to) * p * p; p < 1 ? requestAnimationFrame(st) : res(); }; st(); });
  }
  const rev = async (from, to, up, down) => {
    const n = 16; for (let i = 0; i <= n; i++) { if (skipped) return; setRPM(from + (to - from) * (i / n), up / n / 1000); await sleep(up / n); }
    for (let i = 0; i <= n; i++) { if (skipped) return; setRPM(to - (to - 1000) * (i / n), down / n / 1000); await sleep(down / n); }
  };

  function finish() {
    if (finished) return; finished = true;
    stopEngine(.4); intro.classList.remove('cine'); intro.classList.add('done');
    document.body.classList.remove('locked'); document.body.classList.add('ready');
    setTimeout(() => { cancelAnimationFrame(raf); intro.remove(); }, 1300);
    if (actx) setTimeout(() => actx.close().catch(() => {}), 3500);
    startSite();
  }

  /* ================= SEQUENCE ================= */
  async function run() {
    if (started) return; started = true;
    gate.classList.add('off'); initAudio(); if (actx && actx.state === 'suspended') actx.resume();
    raf = requestAnimationFrame(frame);
    if (reduce) { title.classList.add('on'); await sleep(900); return finish(); }

    intro.classList.add('cine'); scene.classList.add('on'); hud.classList.add('on'); zoomTarget = 1.06;
    hudState.textContent = 'IGNITION';
    await sleep(1400); if (skipped) return;
    lights(true); await sleep(220); lights(false); await sleep(160); lights(true);
    await sleep(600); if (skipped) return;

    hudState.textContent = 'CRANKING'; crank(); setRPM(250); await sleep(950); if (skipped) return;
    startEngine(); hudState.textContent = 'IDLE'; setRPM(850); pop(.7); burst(.55);  // first-fire cough
    await sleep(250); setRPM(1000);
    for (let i = 0; i < 4; i++) { await sleep(280 + Math.random() * 200); if (skipped) return; tick(.15); if (i === 2) { pop(.3); burst(.28, Math.random() < .5 ? 0 : 1); } }
    await sleep(500); if (skipped) return;

    hudState.textContent = 'REV 1'; await rev(1000, 4300, 480, 650); if (skipped) return;
    await sleep(120); hudState.textContent = 'REV 2'; await rev(1000, 6100, 600, 780); if (skipped) return;
    await sleep(260); if (skipped) return;

    hudState.textContent = 'LIMITER'; zoomTarget = 1.14;
    for (let i = 0; i <= 12; i++) { if (skipped) return; setRPM(1000 + 6800 * (i / 12), .06); await sleep(50); }
    for (let i = 0; i < 8; i++) { if (skipped) return; setRPM(7800 - (i % 2) * 520, .03); pop(.22); burst(.3, i % 2); await sleep(68); }

    hudState.textContent = 'LIFT-OFF'; setRPM(3200, .2);
    for (let i = 0; i < 12; i++) {                    // overrun crackle
      if (skipped) return; const s = .25 + Math.random() * .55; pop(s); burst(s, Math.random() < .5 ? 0 : 1);
      if (Math.random() < .6) { tick(.35); } setRPM(2900 - i * 160, .1); await sleep(55 + Math.random() * 120);
    }
    await sleep(240); if (skipped) return;
    // the silence before the bang
    stopEngine(.12); setRPM(700, .2); await sleep(380); if (skipped) return;

    // === BANG, in slow motion ===
    hudState.textContent = 'BOOM'; bang(); burst(1.7); doFlash(.9); ab = 1; shakeAmp = 1; zoomTarget = 1.22;
    setTimeout(() => { burst(1.2); doFlash(.45); shakeAmp = .5; }, 170);
    slowmo(.16, 650, 1400);
    await sleep(1100); if (skipped) return;

    hud.classList.remove('on'); title.classList.add('on');
    await sleep(2700); if (skipped) return;

    zoomTarget = 3; scene.style.opacity = 0;
    title.style.transition = 'opacity 1s, transform 1.6s cubic-bezier(.6,0,.2,1)'; title.style.opacity = 0; title.style.transform = 'scale(1.4)';
    await sleep(800); finish();
  }

  /* ================= SITE ================= */
  function startSite() {
    $('yr').textContent = new Date().getFullYear();
    const nav = $('nav'), on = () => nav.classList.toggle('solid', scrollY > 40); addEventListener('scroll', on, { passive: true }); on();
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .15 });
    document.querySelectorAll('.reveal').forEach((el, i) => { el.style.transitionDelay = (i % 3) * .08 + 's'; io.observe(el); });
    document.querySelectorAll('[data-count]').forEach(el => {
      const end = +el.dataset.count, t0 = performance.now() + 700;
      const tk = t => { const p = Math.min(1, Math.max(0, (t - t0) / 1600)); el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tk); }; requestAnimationFrame(tk);
    });
  }

  $('start').addEventListener('click', run);
  $('skip').addEventListener('click', () => { skipped = true; gate.classList.add('off'); finish(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !finished) { skipped = true; finish(); } });
})();
