(() => {
  const $ = id => document.getElementById(id);
  const intro = $('intro'), gate = $('gate'), scene = $('scene'), hud = $('hud');
  const title = $('title'), flash = $('flash'), canvas = $('fx'), ctx = canvas.getContext('2d');
  const rpmNum = $('rpmNum'), rpmBar = $('rpmBar'), hudState = $('hudState');
  const tl = ['tlL', 'tlR', 'tlC'].map($), glow = $('tailGlow');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let skipped = false, finished = false, actx = null, master = null, eng = null;

  /* ---------- canvas / particles ---------- */
  let W, H, DPR;
  const resize = () => {
    DPR = Math.min(devicePixelRatio || 1, 2);
    W = canvas.width = innerWidth * DPR; H = canvas.height = innerHeight * DPR;
  };
  addEventListener('resize', resize); resize();

  const parts = [];
  const exhausts = () => ['tipL', 'tipR'].map(id => {
    const r = $(id).getBoundingClientRect();
    return { x: (r.left + r.width / 2) * DPR, y: (r.top + r.height / 2) * DPR, s: r.width * DPR };
  });

  // flame burst: size 0..1+
  function burst(size = 1) {
    exhausts().forEach(e => {
      const n = Math.floor(30 + 90 * size);
      for (let i = 0; i < n; i++) {
        const a = Math.PI / 2 + (Math.random() - .5) * (.55 + size * .25);   // toward viewer/down & out
        const sp = (2 + Math.random() * 9) * size * DPR;
        parts.push({
          x: e.x + (Math.random() - .5) * e.s * .3, y: e.y,
          vx: Math.cos(a) * sp * (Math.random() < .5 ? -1 : 1) * .6 + (Math.random() - .5) * sp * .5,
          vy: Math.sin(a) * sp * .55 - Math.random() * 2 * DPR,
          life: 1, decay: .018 + Math.random() * .03, r: (e.s * (.12 + Math.random() * .3)) * (.5 + size * .5),
          type: 'fire'
        });
      }
      // sparks
      for (let i = 0; i < 18 * size; i++) {
        const a = Math.random() * Math.PI * 2, sp = (3 + Math.random() * 14) * DPR * size;
        parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * .7 + 2 * DPR, life: 1, decay: .014 + Math.random() * .02, r: (1 + Math.random() * 1.8) * DPR, type: 'spark' });
      }
    });
  }

  let raf;
  function loop() {
    ctx.clearRect(0, 0, W, H);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx; p.y += p.vy; p.life -= p.decay;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      if (p.type === 'fire') {
        p.vx *= .96; p.vy *= .97; p.vy -= .02 * DPR;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (1.4 - p.life * .5));
        const l = p.life;
        g.addColorStop(0, `rgba(255,${Math.floor(220 * l + 30)},${Math.floor(150 * l)},${l})`);
        g.addColorStop(.35, `rgba(255,${Math.floor(120 * l + 20)},20,${l * .75})`);
        g.addColorStop(1, 'rgba(160,20,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 1.6, 0, 7); ctx.fill();
      } else {
        p.vy += .25 * DPR;
        ctx.strokeStyle = `rgba(255,${Math.floor(180 * p.life + 40)},60,${p.life})`;
        ctx.lineWidth = p.r; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2, p.y - p.vy * 2); ctx.stroke();
      }
    }
    raf = requestAnimationFrame(loop);
  }

  /* ---------- audio (synthesised, no files) ---------- */
  function initAudio() {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); master.gain.value = .9;
      const comp = actx.createDynamicsCompressor(); master.connect(comp); comp.connect(actx.destination);
    } catch (e) { actx = null; }
  }
  function noiseBuf(d = 1) {
    const b = actx.createBuffer(1, actx.sampleRate * d, actx.sampleRate), c = b.getChannelData(0);
    for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1;
    return b;
  }
  function startEngine() {
    if (!actx) return;
    const t = actx.currentTime;
    const out = actx.createGain(); out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(.5, t + .8);
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.Q.value = 3;
    const shaper = actx.createWaveShaper(); const cur = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; cur[i] = Math.tanh(x * 3); } shaper.curve = cur;
    const oscs = [1, 2, .5].map((m, i) => {
      const o = actx.createOscillator(); o.type = i === 2 ? 'sine' : 'sawtooth'; o.frequency.value = 38 * m;
      const g = actx.createGain(); g.gain.value = [.5, .22, .6][i];
      o.connect(g); g.connect(shaper); o.start(); return { o, m };
    });
    // firing-pulse flutter for that V-engine burble
    const lfo = actx.createOscillator(), lg = actx.createGain(); lfo.frequency.value = 19; lg.gain.value = .35;
    const am = actx.createGain(); am.gain.value = .65; lfo.connect(lg); lg.connect(am.gain); lfo.start();
    shaper.connect(lp); lp.connect(am); am.connect(out); out.connect(master);
    eng = { oscs, lp, lfo, out, am };
  }
  function setRPM(rpm, ramp = .15) {
    rpmNum.textContent = Math.round(rpm / 10) * 10;
    rpmBar.style.width = Math.min(100, rpm / 80) + '%';
    if (!eng) return;
    const t = actx.currentTime, f = rpm / 60 / 2 * 1.0 * 2; // fundamental-ish
    eng.oscs.forEach(({ o, m }) => o.frequency.linearRampToValueAtTime(f * m * .8, t + ramp));
    eng.lp.frequency.linearRampToValueAtTime(350 + rpm * .45, t + ramp);
    eng.lfo.frequency.linearRampToValueAtTime(rpm / 60 * 2 / 2, t + ramp);
  }
  function stopEngine(fade = .5) {
    if (!eng) return; const t = actx.currentTime;
    eng.out.gain.cancelScheduledValues(t); eng.out.gain.linearRampToValueAtTime(0, t + fade);
    const e = eng; eng = null;
    setTimeout(() => e.oscs.forEach(x => x.o.stop()), fade * 1000 + 100); e.lfo.stop(actx.currentTime + fade + .1);
  }
  function crank() {
    if (!actx) return; const t = actx.currentTime;
    const o = actx.createOscillator(), g = actx.createGain(), lp = actx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(14, t); o.frequency.linearRampToValueAtTime(22, t + .9);
    lp.type = 'lowpass'; lp.frequency.value = 180; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.5, t + .1); g.gain.linearRampToValueAtTime(0, t + 1);
    o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 1.1);
    // starter whine
    const w = actx.createOscillator(), wg = actx.createGain(); w.type = 'triangle'; w.frequency.setValueAtTime(220, t); w.frequency.linearRampToValueAtTime(330, t + .9);
    wg.gain.setValueAtTime(.05, t); wg.gain.linearRampToValueAtTime(0, t + 1); w.connect(wg); wg.connect(master); w.start(t); w.stop(t + 1.1);
  }
  // loud exhaust pop / bang
  function pop(size = 1) {
    if (!actx) return; const t = actx.currentTime;
    const n = actx.createBufferSource(); n.buffer = noiseBuf(.6);
    const bp = actx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.setValueAtTime(2500 + 3000 * size, t); bp.frequency.exponentialRampToValueAtTime(120, t + .25 + .35 * size);
    const g = actx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.9 * Math.min(1, .5 + size), t + .004); g.gain.exponentialRampToValueAtTime(.001, t + .12 + .45 * size);
    n.connect(bp); bp.connect(g); g.connect(master); n.start(t);
    // thump
    const o = actx.createOscillator(), og = actx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(140 - 40 * size, t); o.frequency.exponentialRampToValueAtTime(34, t + .25);
    og.gain.setValueAtTime(.9 * size + .2, t); og.gain.exponentialRampToValueAtTime(.001, t + .35); o.connect(og); og.connect(master); o.start(t); o.stop(t + .4);
  }

  /* ---------- visuals helpers ---------- */
  const lights = on => { tl.forEach(e => e.classList.toggle('on', on)); glow.classList.toggle('on', on); intro.style.setProperty('--glow', on ? .35 : 0); };
  const doFlash = (o = .9) => { flash.style.transition = 'none'; flash.style.opacity = o; requestAnimationFrame(() => { flash.style.transition = 'opacity .5s ease-out'; flash.style.opacity = 0; }); };
  const retrig = (cls) => { scene.classList.remove(cls); void scene.offsetWidth; scene.classList.add(cls); };
  const rev = async (from, to, up, down) => {
    const steps = 14;
    for (let i = 0; i <= steps; i++) { if (skipped) return; setRPM(from + (to - from) * (i / steps), up / steps / 1000); await sleep(up / steps); }
    for (let i = 0; i <= steps; i++) { if (skipped) return; setRPM(to - (to - 1000) * (i / steps), down / steps / 1000); await sleep(down / steps); }
  };

  /* ---------- reveal the site ---------- */
  function finish() {
    if (finished) return; finished = true;
    stopEngine(.4); cancelAnimationFrame(raf);
    intro.classList.add('done');
    document.body.classList.remove('locked'); document.body.classList.add('ready');
    setTimeout(() => { intro.remove(); }, 1200);
    if (actx) setTimeout(() => actx.close().catch(() => {}), 2500);
    startSite();
  }

  /* ---------- the sequence ---------- */
  async function run() {
    gate.classList.add('off');
    initAudio(); if (actx && actx.state === 'suspended') actx.resume();
    loop();
    if (reduce) { title.classList.add('on'); await sleep(900); return finish(); }

    scene.classList.add('on'); hud.classList.add('on'); hudState.textContent = 'IGNITION';
    await sleep(900); if (skipped) return;
    lights(true); await sleep(250); lights(false); await sleep(180); lights(true);   // dash-light flicker
    await sleep(500); if (skipped) return;

    hudState.textContent = 'CRANKING'; crank(); setRPM(200); await sleep(950); if (skipped) return;
    startEngine(); hudState.textContent = 'IDLE'; scene.classList.add('rumble');
    setRPM(900); await sleep(300); setRPM(1000); pop(.25); burst(.25);
    await sleep(1300); if (skipped) return;

    hudState.textContent = 'REV'; await rev(1000, 4200, 520, 600); if (skipped) return;
    await sleep(150);
    await rev(1000, 6000, 640, 700); if (skipped) return;
    await sleep(200);

    // final: hit the limiter, then lift-off crackle -> big bang
    hudState.textContent = 'LIMITER';
    for (let i = 0; i <= 12; i++) { if (skipped) return; setRPM(1000 + 6800 * (i / 12), .06); await sleep(55); }
    for (let i = 0; i < 6; i++) { if (skipped) return; setRPM(7600 + (i % 2 ? 0 : -450), .03); pop(.18); burst(.18); await sleep(75); }
    hudState.textContent = 'LIFT-OFF';
    setRPM(3000, .2);
    // crackle
    for (let i = 0; i < 9; i++) {
      if (skipped) return;
      const s = .25 + Math.random() * .45; pop(s); burst(s);
      setRPM(2800 - i * 150, .1);
      await sleep(70 + Math.random() * 110);
    }
    await sleep(160); if (skipped) return;

    // BANG
    hudState.textContent = 'BOOM';
    scene.classList.remove('rumble'); retrig('shake');
    pop(1.4); burst(1.6); doFlash(.95);
    setTimeout(() => { pop(.9); burst(1.1); doFlash(.5); }, 150);
    stopEngine(.9); setRPM(900, .3);
    await sleep(500); if (skipped) return;

    title.classList.add('on'); hud.classList.remove('on');
    await sleep(2300); if (skipped) return;

    // push through and open
    scene.classList.remove('shake'); scene.classList.add('push');
    title.style.transition = 'opacity 1s, transform 1.6s cubic-bezier(.6,0,.2,1)'; title.style.opacity = 0; title.style.transform = 'scale(1.4)';
    await sleep(900); finish();
  }

  /* ---------- site behaviours ---------- */
  function startSite() {
    $('yr').textContent = new Date().getFullYear();
    const nav = $('nav'); const onScroll = () => nav.classList.toggle('solid', scrollY > 40);
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return; e.target.classList.add('in');
      if (e.target.classList.contains('dyno')) e.target.classList.add('in'); io.unobserve(e.target);
    }), { threshold: .15 });
    document.querySelectorAll('.reveal').forEach((el, i) => { el.style.transitionDelay = (i % 3) * .08 + 's'; io.observe(el); });
    document.querySelectorAll('[data-count]').forEach(el => {
      const end = +el.dataset.count, t0 = performance.now() + 700;
      const tick = t => { const p = Math.min(1, Math.max(0, (t - t0) / 1600)); el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
  }

  $('start').addEventListener('click', run);
  $('skip').addEventListener('click', () => { skipped = true; gate.classList.add('off'); finish(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !finished) { skipped = true; finish(); } });
})();
