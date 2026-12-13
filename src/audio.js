// Synthesised engine soundtrack for the 7 s intro (no audio files). Driven by the timeline clock via update(t).
// Browsers block audio until a user gesture: enable() is called on autoplay attempt and on the first gesture / sound button.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Backfire / overrun events shared by sound and flames: [time(s), size 0..1]
// [time, size, side]  side: 0 = left outlet (+X), 1 = right outlet (-X), 2 = both
export const EVENTS = [[4.0, .35, 0], [4.04, .5, 1], [4.1, .45, 0], [4.13, .6, 1], [4.17, .7, 0], [4.2, .65, 1], [4.25, .45, 0], [4.32, .35, 1],   // anti-lag crackle on the rev (matches the recording)
  [4.73, .55, 0], [4.785, 1, 2], [4.86, .5, 1], [4.95, .45, 0], [5.06, .35, 1], [5.18, .25, 0]];                                     // lift-off pops, the big one forges the logo
// RPM curve over the timeline (seconds)
export const rpmAt = t => {
  if (t < 3.0) return 0;
  if (t < 3.25) return 300 + 1250 * smooth(3.0, 3.25, t);                    // fires, flares to idle
  if (t < 3.9) return 1520 + 60 * Math.sin((t - 3.25) * 7);                  // GT3 idle ~1500, slightly lumpy
  if (t < 4.5) return 1560 + 5350 * smooth(3.9, 4.45, t);                    // sharp blip to ~6900
  if (t < 5.5) return 6900 - 5380 * (1 - Math.exp(-(t - 4.5) * 3.4)) / (1 - Math.exp(-3.4)); // light flywheel: falls quickly
  return 1520 + 30 * Math.sin(t * 6);
};


export const WORKLET = `
// BMW P58-style twin-turbo inline-6 (GT3): 3 firing events / crank rev, short open side-exit pipe, light flywheel, wastegate chuff, anti-lag crackle
class Eng extends AudioWorkletProcessor {
  constructor() {
    super(); const sr = sampleRate; this.sr = sr;
    this.rpm = 0; this.trpm = 0; this.load = 0; this.tload = 0; this.ph = 0; this.cyl = -1;
    this.N1 = Math.floor(sr * .03); this.d1 = new Float32Array(this.N1); this.i1 = 0; this.D1 = Math.floor(sr * .0071);    // short straight pipe → raspy, hollow
    this.N2 = Math.floor(sr * .01); this.d2 = new Float32Array(this.N2); this.i2 = 0; this.D2 = Math.floor(sr * .0027);    // tail-pipe cavity
    this.lp1 = 0; this.lp2 = 0; this.nl = 0; this.nl2 = 0; this.nl3 = 0; this.pulse = 0; this.pt = 1e9; this.plen = Math.floor(sr * .0013);
    this.crack = 0; this.rasp = 0; this.thump = 0; this.tph = 0; this.tw1 = 0; this.tw2 = 0; this.chuff = 0; this.chT = 0; this.xp = 0; this.yp = 0; this.pops = []; this.body = 0; this.vt = 0;
    this.port.onmessage = e => { const m = e.data; if (m.rpm !== undefined) this.trpm = m.rpm; if (m.load !== undefined) this.tload = m.load;
      if (m.pop) this.pops.push(m.pop); if (m.bov) { this.chuff = 1; this.chT = 0; } if (m.kill) this.dead = true; };
  }
  process(_, outs) {
    if (this.dead) return false;
    const o = outs[0][0], sr = this.sr;
    for (let i = 0; i < o.length; i++) {
      this.rpm += (this.trpm - this.rpm) * (this.trpm < this.rpm ? .0016 : .0011);        // light flywheel: revs fall fast
      this.load += (this.tload - this.load) * .003;
      const rn = Math.min(1, this.rpm / 7000);
      if (this.rpm > 60) {
        this.ph += this.rpm / 60 / sr;
        const c = Math.floor(this.ph * 3);
        if (c !== this.cyl) { this.cyl = c;
          const bias = [1, .86, 1.1][c % 3];
          this.pulse = (.35 + .65 * this.load) * bias * (.88 + .24 * Math.random()); this.pt = 0;
          this.rasp += this.pulse * (.5 + .9 * this.load); this.crack += this.pulse * .25 * (this.load + .1); }
      }
      let exc = 0;
      if (this.pt < this.plen) { exc = this.pulse * Math.sin(Math.PI * this.pt / this.plen); this.pt++; }
      if (this.pops.length) { const p = this.pops.shift(); exc += 4 * p; this.crack += p * 2.2; this.rasp += p * 1.2; this.thump = Math.max(this.thump, p); }
      const n = Math.random() * 2 - 1;
      const v1 = this.d1[(this.i1 - this.D1 + this.N1) % this.N1]; this.lp1 += (v1 - this.lp1) * .62;
      this.d1[this.i1] = exc + this.lp1 * .86; this.i1 = (this.i1 + 1) % this.N1;
      const v2 = this.d2[(this.i2 - this.D2 + this.N2) % this.N2]; this.lp2 += (v2 - this.lp2) * .7;
      this.d2[this.i2] = this.lp1 * .6 + this.lp2 * .5; this.i2 = (this.i2 + 1) % this.N2;
      this.nl += (n - this.nl) * .05; this.nl2 += (n - this.nl2) * .45; this.nl3 += (n - this.nl3) * .8;
      const intake = this.nl * this.load * rn * .26;                                          // loud induction roar
      const rasp = (n - this.nl2) * this.rasp * .55; this.rasp *= .9965;                      // exhaust rasp — the GT3 edge
      const crk = (n - this.nl3) * this.crack * .8; this.crack *= .9984;
      const th = Math.sin(this.tph) * this.thump * .7; this.tph += 6.2832 * 88 / sr; this.thump *= .9995;
      this.vt += 1; const valve = (n - this.nl3) * (this.vt % 40 < 3 ? 1 : 0) * .02 * rn;       // valve-train / injector ticking
      let turbo = 0;
      if (this.rpm > 2500 && this.load > .2) {
        const b = this.load * Math.min(1, (this.rpm - 2500) / 3800);
        this.tw1 += 6.2832 * (2400 + this.rpm * 1.7) / sr; this.tw2 += 6.2832 * (3100 + this.rpm * 2.1) / sr;
        turbo = (Math.sin(this.tw1) + .6 * Math.sin(this.tw2)) * b * .02 + (n - this.nl3) * b * .02;   // twin-turbo whistle + compressor hiss
      }
      let chuff = 0;
      if (this.chuff > .001) { this.chT += 1 / sr; const gate = Math.sin(6.2832 * 13 * this.chT) > -.2 ? 1 : .08; chuff = (n - this.nl2) * this.chuff * gate * .45; this.chuff *= .99991; }   // wastegate / blow-off chuff-chuff
      let x = exc * .3 + this.lp1 * 1.05 + this.lp2 * .8 + intake + rasp + crk + th + turbo + chuff + valve;
      this.body += (x - this.body) * .025; x += this.body * .35;
      const y = x - this.xp + .995 * this.yp; this.xp = x; this.yp = y;
      o[i] = Math.tanh(y * 1.9) * .88;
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
    wave(d) { if (!an) return false; an.getByteTimeDomainData(d); return true; },   // live waveform for the sound control's scope
    level() { if (!an) return 0; const d = new Uint8Array(an.fftSize); an.getByteTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v - 128)); return m / 128; },
    async enable() {
      if (!ctx && !buildContext()) return false;
      try { await ctx.resume(); } catch (_) {}
      if (ctx.state !== 'running') return false;
      await loadSample();
      if (!sample) return false;                                          // the synthesised engine sounded artificial: play a real recording or nothing
      if (sample) { src = ctx.createBufferSource(); src.buffer = sample; src.connect(bus); src.start(0, Math.min(lastT, sample.duration - .01)); }   // sync to the video clock
      else { try { await startSynth(); } catch (e) { console.warn('engine worklet unavailable', e); return false; } }
      enabled = true; master.gain.setTargetAtTime(.62, ctx.currentTime, .08);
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
