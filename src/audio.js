// Synthesised engine soundtrack for the 7 s intro (no audio files). Driven by the timeline clock via update(t).
// Browsers block audio until a user gesture: enable() is called on autoplay attempt and on the first gesture / sound button.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Backfire / overrun events shared by sound and flames: [time(s), size 0..1]
export const EVENTS = [[4.58, .3], [4.66, .42], [4.75, 1], [4.87, .38], [4.94, .55], [5.06, .3], [5.2, .22]];
// RPM curve over the timeline (seconds)
export const rpmAt = t => {
  if (t < 3.0) return 0;
  if (t < 3.3) return 250 + 650 * smooth(3.0, 3.3, t);                       // fires & catches
  if (t < 3.9) return 880 + 90 * Math.sin((t - 3.3) * 5);                    // idle
  if (t < 4.5) return 950 + 3400 * smooth(3.9, 4.5, t);                      // blip
  if (t < 5.3) return 4350 - 3380 * smooth(4.5, 5.3, t);                     // lift-off, back to idle
  return 940 + 25 * Math.sin(t * 4);
};


export const WORKLET = `
class Eng extends AudioWorkletProcessor {
  constructor() {
    super(); const sr = sampleRate; this.sr = sr;
    this.rpm = 0; this.trpm = 0; this.load = 0; this.tload = 0; this.ph = 0; this.cyl = -1;
    this.N1 = Math.floor(sr * .04); this.d1 = new Float32Array(this.N1); this.i1 = 0; this.D1 = Math.floor(sr * .0108);   // main pipe  (~1.85 m round trip)
    this.N2 = Math.floor(sr * .02); this.d2 = new Float32Array(this.N2); this.i2 = 0; this.D2 = Math.floor(sr * .0041);   // rear silencer cavity
    this.lp1 = 0; this.lp2 = 0; this.nl = 0; this.nl2 = 0; this.pulse = 0; this.pt = 1e9; this.plen = Math.floor(sr * .0024);
    this.crack = 0; this.thump = 0; this.tph = 0; this.bov = 0; this.xp = 0; this.yp = 0; this.pops = []; this.tw = 0; this.bodyLP = 0;
    this.port.onmessage = e => { const m = e.data; if (m.rpm !== undefined) this.trpm = m.rpm; if (m.load !== undefined) this.tload = m.load;
      if (m.pop) this.pops.push(m.pop); if (m.bov) this.bov = 1; if (m.kill) this.dead = true; };
  }
  process(_, outs) {
    if (this.dead) return false;
    const o = outs[0][0], sr = this.sr;
    for (let i = 0; i < o.length; i++) {
      this.rpm += (this.trpm - this.rpm) * .00045; this.load += (this.tload - this.load) * .0016;
      if (this.rpm > 60) {
        this.ph += this.rpm / 60 / sr;
        const c = Math.floor(this.ph * 3);                                 // inline-6, 4-stroke: 3 firing events per crank rev
        if (c !== this.cyl) { this.cyl = c;
          const idx = c % 3, bias = [1, .9, 1.07][idx];                      // slight cylinder-to-cylinder imbalance
          this.pulse = (.3 + .7 * this.load) * bias * (.86 + .28 * Math.random()); this.pt = 0; this.crack += this.pulse * .5 * (this.load + .15); }
      }
      let exc = 0;
      if (this.pt < this.plen) { exc = this.pulse * Math.sin(Math.PI * this.pt / this.plen); this.pt++; }
      if (this.pops.length) { const p = this.pops.shift(); exc += 3.2 * p; this.crack += p * 1.6; this.thump = Math.max(this.thump, p); }
      const n = Math.random() * 2 - 1;
      const v1 = this.d1[(this.i1 - this.D1 + this.N1) % this.N1]; this.lp1 += (v1 - this.lp1) * .33;
      this.d1[this.i1] = exc + this.lp1 * .83; this.i1 = (this.i1 + 1) % this.N1;
      const v2 = this.d2[(this.i2 - this.D2 + this.N2) % this.N2]; this.lp2 += (v2 - this.lp2) * .5;
      this.d2[this.i2] = this.lp1 * .6 + this.lp2 * .55; this.i2 = (this.i2 + 1) % this.N2;
      this.nl += (n - this.nl) * .06; this.nl2 += (n - this.nl2) * .5;
      const intake = this.nl * this.load * Math.min(1, this.rpm / 6000) * .22;
      const crk = (n - this.nl2) * this.crack * .75; this.crack *= .9986;
      const th = Math.sin(this.tph) * this.thump * .9; this.tph += 6.2832 * 78 / sr; this.thump *= .9997;
      let turbo = 0; if (this.rpm > 2200 && this.load > .25) { this.tw += 6.2832 * (1800 + this.rpm * 1.25) / sr; turbo = Math.sin(this.tw) * this.load * Math.min(1, (this.rpm - 2200) / 3500) * .022; }
      const bov = (n - this.nl) * this.bov * .3; this.bov *= .99993;
      let x = exc * .25 + this.lp1 * 1.0 + this.lp2 * .8 + intake + crk + th + turbo + bov;
      this.bodyLP += (x - this.bodyLP) * .02; x += this.bodyLP * .5;           // block / chest resonance
      const y = x - this.xp + .995 * this.yp; this.xp = x; this.yp = y;      // DC blocker
      o[i] = Math.tanh(y * 1.5) * .9;
    }
    return true;
  }
}
registerProcessor('rei-engine', Eng);
`;

export function createAudio() {
  let ctx = null, master, bus, an, node = null, enabled = false, lastT = 0, fired = new Set(), noise = null, sample = null, src = null, sampleTried = false;
  const SAMPLE_URL = 'assets/audio/rei-engine.mp3';   // optional: drop a real recording here (see assets/audio/README.md)

  const buildContext = () => {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 11000;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5;
    bus = ctx.createGain();
    const len = ctx.sampleRate * 1.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);          // small concrete-garage tail
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    const conv = ctx.createConvolver(); conv.buffer = ir; const wet = ctx.createGain(); wet.gain.value = .22;
    bus.connect(lp); bus.connect(conv); conv.connect(wet); wet.connect(lp); lp.connect(comp); comp.connect(master);
    an = ctx.createAnalyser(); an.fftSize = 512; master.connect(an); master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return true;
  };

  async function loadSample() {            // a real recording (if present) replaces the synthesised engine
    if (sampleTried) return; sampleTried = true;
    try { const r = await fetch(SAMPLE_URL); if (!r.ok || !/audio|octet/.test(r.headers.get('content-type') || '')) return; sample = await ctx.decodeAudioData(await r.arrayBuffer()); } catch (_) {}
  }
  async function startSynth() {
    if (node) return;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    node = new AudioWorkletNode(ctx, 'rei-engine', { numberOfInputs: 0, outputChannelCount: [1] });
    const g = ctx.createGain(); g.gain.value = .9; node.connect(g); g.connect(bus);
  }
  function crank() {
    const t = ctx.currentTime;
    for (let i = 0; i < 6; i++) {                                           // starter chugs + solenoid
      const tt = t + i * .15, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = 24 + i * 1.6; lp.type = 'lowpass'; lp.frequency.value = 200;
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(.5, tt + .02); g.gain.exponentialRampToValueAtTime(.001, tt + .13);
      o.connect(lp); lp.connect(g); g.connect(bus); o.start(tt); o.stop(tt + .15);
    }
    const w = ctx.createOscillator(), wg = ctx.createGain(); w.type = 'triangle'; w.frequency.setValueAtTime(380, t); w.frequency.linearRampToValueAtTime(600, t + .9);
    wg.gain.setValueAtTime(.03, t); wg.gain.linearRampToValueAtTime(0, t + .95); w.connect(wg); wg.connect(bus); w.start(t); w.stop(t + 1);
  }
  function click() {
    const t = ctx.currentTime, n = ctx.createBufferSource(); n.buffer = noise; const g = ctx.createGain(), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .03); n.connect(hp); hp.connect(g); g.connect(bus); n.start(t, Math.random() * .5, .05);
  }

  const api = {
    get enabled() { return enabled; },
    get state() { return ctx ? ctx.state : 'none'; },
    get usingSample() { return !!sample; },
    level() { if (!an) return 0; const d = new Uint8Array(an.fftSize); an.getByteTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v - 128)); return m / 128; },
    async enable() {
      if (!ctx && !buildContext()) return false;
      try { await ctx.resume(); } catch (_) {}
      if (ctx.state !== 'running') return false;
      await loadSample();
      if (sample) { src = ctx.createBufferSource(); src.buffer = sample; src.connect(bus); src.start(0, Math.min(lastT, sample.duration - .01)); }   // sync to the video clock
      else { try { await startSynth(); } catch (e) { console.warn('engine worklet unavailable', e); return false; } }
      enabled = true; master.gain.setTargetAtTime(.6, ctx.currentTime, .08);
      fired = new Set([...EVENTS.filter(e => e[0] < lastT).map(e => 'p' + e[0]), ...(lastT > 2.05 ? ['click'] : []), ...(lastT > 2.2 ? ['crank'] : [])]);
      return true;
    },
    mute() { enabled = false; if (ctx) master.gain.setTargetAtTime(0, ctx.currentTime, .05); },
    update(t) {
      lastT = t; if (!enabled || !ctx) return;
      if (!sample) {
        if (t >= 2.05 && !fired.has('click')) { fired.add('click'); click(); setTimeout(click, 140); }
        if (t >= 2.05 && t < 3.0 && !fired.has('crank')) { fired.add('crank'); crank(); }
        if (node) {
          const r = rpmAt(t), load = (t > 3.3 && t < 4.5) ? Math.min(1, .2 + (t - 3.9) * 1.6) : (t >= 3.0 && t <= 3.3 ? .3 : .02);
          node.port.postMessage({ rpm: r, load: t >= 3.9 && t < 4.5 ? 1 : (t < 3.9 ? .22 : 0) });
          if (t >= 4.5 && !fired.has('bov')) { fired.add('bov'); node.port.postMessage({ bov: 1 }); }
        }
        EVENTS.forEach(([x, s]) => { if (t >= x && !fired.has('p' + x)) { fired.add('p' + x); node?.port.postMessage({ pop: s }); } });
      }
      if (t > 6) master.gain.setTargetAtTime(Math.max(0, .6 * (1 - (t - 6))), ctx.currentTime, .1);
    },
    stop() { try { node?.port.postMessage({ kill: 1 }); } catch (_) {} try { src?.stop(); } catch (_) {} node = null; src = null; },
    dispose() { api.stop(); enabled = false; setTimeout(() => ctx && ctx.close().catch(() => {}), 800); }
  };
  return api;
}
