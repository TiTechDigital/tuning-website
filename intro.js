// Boot for the cinematic intro. The 3D bundle (Three.js + GSAP + the GLB) is lazy-loaded after the page has painted,
// so the homepage is never blocked. The intro ends by landing on the hero framing and the car stays live behind the page.
// Any failure/slow load falls back to a still frame rendered from the same model.
(() => {
  const $ = id => document.getElementById(id);
  const intro = $('intro'), stage = $('backdrop'), canvas = $('stage'), poster = $('poster'), bar = $('loadbar');
  const logo = { wrap: $('logo'), h: $('logo').querySelector('.mark'), line: $('logo').querySelector('.line'), sub: $('logo').querySelector('p') };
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
    setupMenu();
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .15 });
    document.querySelectorAll('.reveal').forEach((el, i) => { el.style.transitionDelay = (i % 3) * .08 + 's'; io.observe(el); });
    document.querySelectorAll('[data-count]').forEach(el => {
      const end = +el.dataset.count, t0 = performance.now() + 500;
      const tk = t => { const p = Math.min(1, Math.max(0, (t - t0) / 1600)); el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tk); }; requestAnimationFrame(tk);
    });
  }

  // header menu: full-screen on small screens; on every screen the link of the section in view is marked
  function setupMenu() {
    const btn = $('menu-btn'), menu = $('menu'), label = btn.querySelector('span');
    const set = open => {
      btn.setAttribute('aria-expanded', open); label.textContent = open ? 'Mbyll' : 'Menu';
      document.body.classList.toggle('menu-open', open); document.documentElement.style.overflow = open ? 'hidden' : '';
      if (open) { menu.hidden = false; requestAnimationFrame(() => requestAnimationFrame(() => menu.classList.add('open'))); menu.querySelector('a').focus({ preventScroll: true }); }
      else { menu.classList.remove('open'); setTimeout(() => { if (btn.getAttribute('aria-expanded') === 'false') menu.hidden = true; }, 300); }
    };
    btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
    menu.addEventListener('click', e => { if (e.target.closest('a[href^="#"]')) set(false); });
    addEventListener('keydown', e => {
      if (btn.getAttribute('aria-expanded') !== 'true') return;
      if (e.key === 'Escape') { set(false); btn.focus(); }
      if (e.key === 'Tab') {                                                    // keep focus inside the open menu (button + menu links)
        const f = [btn, ...menu.querySelectorAll('a')], i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });
    addEventListener('resize', () => { if (innerWidth > 760 && btn.getAttribute('aria-expanded') === 'true') set(false); });
    const links = document.querySelectorAll('.links a, .menu nav a'), seen = new Map();
    const mark = () => {
      let id = null, best = 0; seen.forEach((r, k) => { if (r > best) { best = r; id = k; } });
      links.forEach(a => a.getAttribute('href') === '#' + id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
    };
    const so = new IntersectionObserver(es => { es.forEach(e => seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0)); mark(); }, { threshold: [0, .25, .5, .75, 1], rootMargin: '-20% 0px -40% 0px' });
    ['sherbimet', 'dyno', 'procesi', 'kontakt'].forEach(id => { const s = $(id); if (s) so.observe(s); });
  }

  // 6–7 s: cross-dissolve into the homepage
  function leave() { if (leaving) return; leaving = true; intro.classList.add('leaving'); startSite(); }
  function finish() {
    if (finished) return; finished = true; clearTimeout(timer); leave();
    ctl?.stopAudio();
    if (ctl) { ctl.skip(); liveHero(); }                                      // land on (or jump to) the hero framing, keep rendering
    setTimeout(() => intro.classList.add('done'), 1000);
  }

  // the live 3D page: the hero (static car) and the windows between every section where a car drives across as you scroll.
  // Each visible transparent band is passed to the 3D module as a screen strip; nothing renders while sections cover the canvas.
  function liveHero() {
    const hero = document.querySelector('.hero'), lanes = [...document.querySelectorAll('.lane')];
    // the parked hero car becomes a still inside the hero, so it scrolls with the page
    const shot = document.createElement('canvas'); shot.className = 'hero-shot'; shot.setAttribute('aria-hidden', 'true');
    hero.prepend(shot); ctl.mountHero(shot); stage.classList.add('off');
    let queued = false;
    const update = () => {
      queued = false; const vh = innerHeight;
      ctl.setPaused(document.hidden); if (document.hidden) return;
      let best = null, bestVis = 0;
      lanes.forEach(el => {
        const r = el.getBoundingClientRect(), i = +el.dataset.lane;
        const vis = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        // pass progress over the scroll range in which the strip is on screen, clipped to what the page can actually scroll
        // (so the strip next to the footer still gets a full pass)
        const y = scrollY, top = r.top + y, maxY = document.documentElement.scrollHeight - vh;
        const y0 = Math.max(0, top - vh), y1 = Math.min(maxY, top + r.height);
        const span = el === lanes[lanes.length - 1] && top + r.height > maxY ? .5 : 1;                    // strip by the footer: the car arrives and parks mid-strip
        const p = y1 > y0 ? span * Math.min(1, Math.max(0, (y - y0) / (y1 - y0))) : .5;
        const score = vis * (1.2 - Math.abs(p - .5));                   // visible strip whose car is mid-pass wins
        if (score > bestVis) { bestVis = score; best = { lane: i, p, el }; }
        if (r.top < vh * 2.5 && r.bottom > -vh) ctl.preload(i);       // fetch the next car before its strip appears
      });
      ctl.setLane(best);
    };
    const q = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    addEventListener('scroll', q, { passive: true }); addEventListener('resize', q); document.addEventListener('visibilitychange', q);
    update();
  }

  // garage list (assets/models/garage.json) → the 3D module; the windows only exist when the 3D page is live
  async function setupGarage(c) {
    try {
      const cars = ((await (await fetch('assets/models/garage.json', { cache: 'no-cache' })).json()).cars || []).filter(x => x && x.file);
      if (!cars.length) return;
      c.setGarage(cars);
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
      if (new URLSearchParams(location.search).has('seek')) { window.__intro = { audio: c.audio, ctl: c, seek: t => c.seek(t, { logo, onProgress: x => intro.classList.toggle('logo-on', x >= 4.78 && x < 6.2) }) }; return; }   // debug: freeze on a frame
      c.play({
        logo,
        onProgress: t => { ctl.audio.update(t); intro.classList.toggle('logo-on', t >= 4.78 && t < 6.2); if (t >= 6.3) leave(); },
        onDone: finish
      });
      setupSound();
    } catch (err) { console.warn('3D intro unavailable, using still fallback', err); fallback(); }
  }

  // ---- sound: try to start straight away; browsers usually need a gesture, so the first click/tap/key (or the button) turns it on
  const snd = $('sound');
  const paint = on => { snd.classList.toggle('on', on); snd.setAttribute('aria-pressed', on); snd.querySelector('span').textContent = on ? 'Fik zërin' : 'Ndiz zërin'; };
  // the sound control is a small oscilloscope of the real engine audio: flat when silent, alive when the engine runs
  function scope() {
    const cv = snd.querySelector('canvas'), g = cv.getContext('2d'), buf = new Uint8Array(512), W = cv.width, H = cv.height;
    const draw = () => {
      if (intro.classList.contains('done')) return;
      g.clearRect(0, 0, W, H);
      const live = ctl && ctl.audio.enabled && ctl.audio.wave(buf);
      g.beginPath();
      for (let x = 0; x <= W; x++) {
        const v = live ? (buf[Math.floor(x / W * 255)] - 128) / 128 : 0;
        const y = H / 2 - Math.max(-1, Math.min(1, v * 3.4)) * (H / 2 - 1.5);
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.lineWidth = 1.5; g.strokeStyle = live ? '#e3312b' : '#6f6e6a'; g.stroke();
      requestAnimationFrame(draw);
    };
    draw();
  }
  // only a real recording is played (assets/audio/rei-engine.mp3); without one the intro stays silent and shows no sound button
  async function setupSound() {
    try { const r = await fetch('assets/audio/rei-engine.mp3', { method: 'HEAD' }); if (!r.ok || !/audio|octet/.test(r.headers.get('content-type') || '')) return; } catch (_) { return; }
    snd.hidden = false; paint(false); scope();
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
