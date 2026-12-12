// Synthesised engine soundtrack for the 7 s intro (no audio files). Driven by the timeline clock via update(t).
// Browsers block audio until a user gesture: enable() is called on autoplay attempt and on the first gesture / sound button.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// RPM curve over the timeline (seconds)
export const rpmAt = t => {
  if (t < 3.0) return 0;
  if (t < 3.3) return 250 + 650 * smooth(3.0, 3.3, t);                       // fires & catches
  if (t < 3.9) return 880 + 90 * Math.sin((t - 3.3) * 5);                    // idle
  if (t < 4.5) return 950 + 3400 * smooth(3.9, 4.5, t);                      // blip
  if (t < 5.3) return 4350 - 3380 * smooth(4.5, 5.3, t);                     // lift-off, back to idle
  return 940 + 25 * Math.sin(t * 4);
};

export function createAudio() {
  let ctx = null, master, bus, an, eng = null, enabled = false, lastT = 0, fired = new Set(), noise = null;
  const crackleTimes = [4.62, 4.71, 4.79, 4.9, 4.97, 5.1];

  const buildContext = () => {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5;
    bus = ctx.createGain();
    const len = ctx.sampleRate * 1.8, ir = ctx.createBuffer(2, len, ctx.sampleRate);          // garage-like reverb tail
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8); }
    const conv = ctx.createConvolver(); conv.buffer = ir; const wet = ctx.createGain(); wet.gain.value = .28;
    bus.connect(lp); bus.connect(conv); conv.connect(wet); wet.connect(lp); lp.connect(comp); comp.connect(master);
    an = ctx.createAnalyser(); an.fftSize = 512; master.connect(an); master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return true;
  };
  const curve = k => { const c = new Float32Array(512); for (let i = 0; i < 512; i++) c[i] = Math.tanh((i / 256 - 1) * k); return c; };

  function startEngine() {
    if (eng) return;
    const mk = (type, g) => { const o = ctx.createOscillator(); o.type = type; const n = ctx.createGain(); n.gain.value = g; o.connect(n); o.start(); return { o, n }; };
    const saw = mk('sawtooth', .36), sq = mk('square', .2), sub = mk('sine', .8), hi = mk('sawtooth', .14);
    const nz = ctx.createBufferSource(); nz.buffer = noise; nz.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = .8; bp.frequency.value = 420; const ng = ctx.createGain(); ng.gain.value = .1; nz.connect(bp); bp.connect(ng); nz.start();
    const mix = ctx.createGain(); [saw, sq, sub, hi].forEach(x => x.n.connect(mix)); ng.connect(mix);
    const sh = ctx.createWaveShaper(); sh.curve = curve(3); sh.oversample = '2x';
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.2;
    const f1 = ctx.createBiquadFilter(); f1.type = 'peaking'; f1.frequency.value = 110; f1.gain.value = 8; f1.Q.value = 1.1;
    const f2 = ctx.createBiquadFilter(); f2.type = 'peaking'; f2.frequency.value = 520; f2.gain.value = 4; f2.Q.value = 1.4;
    const out = ctx.createGain(); out.gain.value = 0;
    mix.connect(sh); sh.connect(lp); lp.connect(f1); f1.connect(f2); f2.connect(out); out.connect(bus);
    const jit = setInterval(() => { [saw, sq, hi].forEach(x => x.o.detune.value = (Math.random() - .5) * 34); bp.frequency.value = 300 + Math.random() * 280; }, 40);
    eng = { saw, sq, sub, hi, lp, out, jit, nodes: [saw, sq, sub, hi] };
  }
  function drive(rpm) {
    if (!eng) return; const now = ctx.currentTime, f = rpm / 60 * 4;   // V8-ish firing frequency
    const set = (p, v) => p.setTargetAtTime(Math.max(1, v), now, .05);
    set(eng.saw.o.frequency, f); set(eng.sq.o.frequency, f / 2); set(eng.sub.o.frequency, f / 2); set(eng.hi.o.frequency, f * 1.5);
    set(eng.lp.frequency, 380 + rpm * .75);
    eng.out.gain.setTargetAtTime(rpm < 1 ? 0 : .42 + Math.min(.4, rpm / 11000), now, .06);
  }
  function crank() {
    const t = ctx.currentTime;
    for (let i = 0; i < 6; i++) {                                           // starter chugs
      const tt = t + i * .15, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = 24 + i * 1.6; lp.type = 'lowpass'; lp.frequency.value = 200;
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(.5, tt + .02); g.gain.exponentialRampToValueAtTime(.001, tt + .13);
      o.connect(lp); lp.connect(g); g.connect(bus); o.start(tt); o.stop(tt + .15);
    }
    const w = ctx.createOscillator(), wg = ctx.createGain(); w.type = 'triangle'; w.frequency.setValueAtTime(380, t); w.frequency.linearRampToValueAtTime(600, t + .9);
    wg.gain.setValueAtTime(.03, t); wg.gain.linearRampToValueAtTime(0, t + .95); w.connect(wg); wg.connect(bus); w.start(t); w.stop(t + 1);
  }
  function click() {                                                       // relay / lamp ignition tick
    const t = ctx.currentTime, n = ctx.createBufferSource(); n.buffer = noise; const g = ctx.createGain(), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .03); n.connect(hp); hp.connect(g); g.connect(bus); n.start(t, Math.random() * .5, .05);
  }
  function pop(size = .5) {
    const t = ctx.currentTime, n = ctx.createBufferSource(); n.buffer = noise;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(2500 + 3500 * size, t); lp.frequency.exponentialRampToValueAtTime(160, t + .25);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.4 + .5 * size, t + .003); g.gain.exponentialRampToValueAtTime(.001, t + .08 + .3 * size);
    n.connect(lp); lp.connect(g); g.connect(bus); n.start(t, Math.random() * .5, .6);
    const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(130 - 40 * size, t); o.frequency.exponentialRampToValueAtTime(36, t + .2);
    og.gain.setValueAtTime(.25 + .5 * size, t); og.gain.exponentialRampToValueAtTime(.001, t + .28); o.connect(og); og.connect(bus); o.start(t); o.stop(t + .3);
  }

  const api = {
    get enabled() { return enabled; },
    get state() { return ctx ? ctx.state : 'none'; },
    level() { if (!an) return 0; const d = new Uint8Array(an.fftSize); an.getByteTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v - 128)); return m / 128; },
    // returns true when sound is actually running
    async enable() {
      if (!ctx && !buildContext()) return false;
      try { await ctx.resume(); } catch (_) {}
      if (ctx.state !== 'running') return false;
      enabled = true; master.gain.setTargetAtTime(.55, ctx.currentTime, .08);
      fired = new Set([...crackleTimes.filter(x => x < lastT), ...(lastT > 3 ? ['crank'] : [])].map(String)); // don't replay what already passed
      return true;
    },
    mute() { enabled = false; if (ctx) master.gain.setTargetAtTime(0, ctx.currentTime, .05); },
    update(t) {
      lastT = t; if (!enabled || !ctx) return;
      if (t >= 2.05 && !fired.has('click')) { fired.add('click'); click(); setTimeout(click, 140); }
      if (t >= 2.05 && t < 3.0 && !fired.has('crank')) { fired.add('crank'); crank(); }
      if (t >= 3.0 && !eng) startEngine();
      crackleTimes.forEach(x => { const k = String(x); if (t >= x && !fired.has(k)) { fired.add(k); pop(.3 + Math.random() * .35); } });
      drive(rpmAt(t));
      // fade everything out as the page takes over (6–7 s)
      if (t > 6) master.gain.setTargetAtTime(Math.max(0, .55 * (1 - (t - 6))), ctx.currentTime, .1);
    },
    stop() { if (eng) { clearInterval(eng.jit); eng.out.gain.setTargetAtTime(0, ctx.currentTime, .1); const e = eng; setTimeout(() => e.nodes.forEach(x => { try { x.o.stop(); } catch (_) {} }), 600); eng = null; } },
    dispose() { api.stop(); enabled = false; setTimeout(() => ctx && ctx.close().catch(() => {}), 800); }
  };
  return api;
}
