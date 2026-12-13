// Boot for the cinematic intro. The 3D bundle (Three.js + GSAP + the GLB) is lazy-loaded after the page has painted,
// so the homepage is never blocked. The intro ends by landing on the hero framing and the car stays live behind the page.
// Any failure/slow load falls back to a still frame rendered from the same model.
(() => {
  const $ = id => document.getElementById(id);
  const intro = $('intro'), stage = $('backdrop'), canvas = $('stage'), poster = $('poster'), bar = $('loadbar');
  const logo = { wrap: $('logo'), h: $('logo').querySelector('h1'), line: $('logo').querySelector('.line'), sub: $('logo').querySelector('p') };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = navigator.connection && (navigator.connection.saveData || /(^|-)2g$/.test(navigator.connection.effectiveType || ''));
  let ctl = null, soundWanted = true, finished = false, leaving = false, siteStarted = false, timer = 0;

  poster.style.backgroundImage = "url('assets/img/intro-poster.webp')";

  const webgl = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (_) { return false; } })();

  function startSite() {
    if (siteStarted) return; siteStarted = true;
    document.body.classList.remove('locked'); document.body.classList.add('ready');
    $('yr').textContent = new Date().getFullYear();
    const nav = $('nav'), on = () => nav.classList.toggle('solid', scrollY > 40); addEventListener('scroll', on, { passive: true }); on();
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .15 });
    document.querySelectorAll('.reveal').forEach((el, i) => { el.style.transitionDelay = (i % 3) * .08 + 's'; io.observe(el); });
    document.querySelectorAll('[data-count]').forEach(el => {
      const end = +el.dataset.count, t0 = performance.now() + 500;
      const tk = t => { const p = Math.min(1, Math.max(0, (t - t0) / 1600)); el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tk); }; requestAnimationFrame(tk);
    });
  }

  // 6–7 s: cross-dissolve into the homepage
  function leave() { if (leaving) return; leaving = true; intro.classList.add('leaving'); startSite(); }
  function finish() {
    if (finished) return; finished = true; clearTimeout(timer); leave();
    ctl?.stopAudio();
    if (ctl) { ctl.skip(); liveHero(); }                                      // land on (or jump to) the hero framing, keep rendering
    setTimeout(() => intro.classList.add('done'), 1000);
  }

  // the live 3D page: hero (cursor parallax, scroll dolly) and the garage windows where a car drives across as you scroll;
  // nothing renders while an opaque section covers the canvas or the tab is hidden
  function liveHero() {
    const hero = document.querySelector('.hero'), lanes = [...document.querySelectorAll('.lane')];
    let queued = false;
    const update = () => {
      queued = false; const vh = innerHeight;
      if (document.hidden) return ctl.setPaused(true); ctl.setPaused(false);
      const hr = hero.getBoundingClientRect(), heroVis = Math.max(0, Math.min(hr.bottom, vh) - Math.max(hr.top, 0));
      let best = null, bestVis = 0;
      lanes.forEach((el, i) => {
        const r = el.getBoundingClientRect(), vis = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        const p = Math.min(1, Math.max(0, (vh - r.top) / (r.height + vh)));
        el.style.setProperty('--p', p.toFixed(4)); el.style.setProperty('--o', Math.max(0, 1 - Math.abs(p - .5) * 3.2).toFixed(3));
        if (vis > bestVis) { bestVis = vis; best = { i, p }; }
        if (r.top < vh * 2.5 && r.bottom > -vh) ctl.preload(+el.dataset.lane);       // fetch the next car before its window opens
      });
      if (heroVis > 0 && heroVis >= bestVis) ctl.setView({ mode: 'hero', s: -hr.top / vh });
      else if (best) ctl.setView({ mode: 'drive', lane: +lanes[best.i].dataset.lane, p: best.p });
      else ctl.setView({ mode: 'off' });
    };
    const q = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    addEventListener('scroll', q, { passive: true }); addEventListener('resize', q); document.addEventListener('visibilitychange', q);
    update();
    if (matchMedia('(pointer:fine)').matches) addEventListener('pointermove', e => ctl.setPointer(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight * 2 - 1)), { passive: true });
  }

  // garage list (assets/models/garage.json) → captions + the 3D module; the windows only exist when the 3D page is live
  async function setupGarage(c) {
    try {
      const cars = ((await (await fetch('assets/models/garage.json', { cache: 'no-cache' })).json()).cars || []).filter(x => x && x.file);
      if (!cars.length) return;
      c.setGarage(cars);
      document.querySelectorAll('.lane').forEach(el => {
        const car = cars[+el.dataset.lane % cars.length];
        el.querySelector('.lane-name').textContent = car.name || ''; el.querySelector('.lane-tag').textContent = car.tag || '';
      });
      document.body.classList.add('drive');
    } catch (e) { console.warn('garage unavailable', e); }
  }

  // high-quality still (rendered from the same GLB) + the same logo reveal, no WebGL needed
  function fallback() {
    if (finished) return; ctl?.stop(); intro.classList.add('fallback', 'logo-on'); stage.classList.add('fallback');
    const L = logo; L.wrap.style.transition = 'opacity 1.2s ease .5s'; requestAnimationFrame(() => { L.wrap.style.opacity = 1; L.line.style.transition = 'transform 1.2s ease .9s'; L.line.style.transform = 'scaleX(1)'; L.sub.style.transition = 'opacity 1s ease 1.3s'; L.sub.style.opacity = 1; });
    setTimeout(leave, reduce ? 3200 : 4000); setTimeout(finish, reduce ? 4400 : 5400);
  }

  async function boot() {
    if (reduce || saveData || !webgl) return fallback();
    timer = setTimeout(() => { if (!ctl) fallback(); }, 9000);            // never keep the visitor waiting
    try {
      const mod = await import('./assets/js/intro3d.js');
      const c = await mod.init({ canvas, modelUrl: 'assets/models/bmw-m4-gt3.glb', onProgress: p => bar.style.setProperty('--p', Math.max(.05, p)) });
      if (finished || intro.classList.contains('fallback')) return c.dispose();
      clearTimeout(timer); ctl = c; intro.classList.add('live'); stage.classList.add('live'); setupGarage(c);
      if (new URLSearchParams(location.search).has('seek')) { window.__intro = { audio: c.audio, ctl: c, seek: t => c.seek(t, { logo, onProgress: x => intro.classList.toggle('logo-on', x >= 4.75 && x < 6.2) }) }; return; }   // debug: freeze on a frame
      c.play({
        logo,
        onProgress: t => { ctl.audio.update(t); intro.classList.toggle('logo-on', t >= 4.75 && t < 6.2); if (t >= 6.3) leave(); },
        onDone: finish
      });
      setupSound();
    } catch (err) { console.warn('3D intro unavailable, using still fallback', err); fallback(); }
  }

  // ---- sound: try to start straight away; browsers usually need a gesture, so the first click/tap/key (or the button) turns it on
  const snd = $('sound');
  const paint = on => { snd.classList.toggle('on', on); snd.setAttribute('aria-pressed', on); snd.querySelector('span').textContent = on ? 'Zëri ndezur' : 'Ndiz zërin'; };
  function setupSound() {
    snd.hidden = false; paint(false);
    const turnOn = async () => { if (!soundWanted) return false; const ok = await ctl.audio.enable(); paint(ok); if (ok) off(); return ok; };
    const gestures = ['pointerdown', 'keydown', 'touchstart'];
    const handler = e => { if (e.target.closest && e.target.closest('#skip')) return; turnOn(); };
    const off = () => gestures.forEach(g => removeEventListener(g, handler, true));
    gestures.forEach(g => addEventListener(g, handler, true));
    turnOn();                                                              // autoplay attempt (works if the browser allows it)
    snd.addEventListener('click', async e => { e.stopPropagation(); if (ctl.audio.enabled) { soundWanted = false; ctl.audio.mute(); paint(false); } else { soundWanted = true; paint(await ctl.audio.enable()); } });
  }

  $('skip').addEventListener('click', () => finish());
  addEventListener('keydown', e => { if (e.key === 'Escape') finish(); });
  // lazy: let the page paint first
  const go = () => 'requestIdleCallback' in window ? requestIdleCallback(boot, { timeout: 600 }) : setTimeout(boot, 120);
  document.readyState === 'complete' ? go() : addEventListener('load', go, { once: true });
})();
