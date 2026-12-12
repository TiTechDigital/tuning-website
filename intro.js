// Boot for the cinematic intro. The 3D bundle (Three.js + GSAP + the GLB) is lazy-loaded after the page has
// painted, so the homepage markup below is never blocked. Any failure/slow load falls back to a still frame.
(() => {
  const $ = id => document.getElementById(id);
  const intro = $('intro'), canvas = $('stage'), poster = $('poster'), bar = $('loadbar');
  const logo = { wrap: $('logo'), h: $('logo').querySelector('h1'), line: $('logo').querySelector('.line'), sub: $('logo').querySelector('p') };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = navigator.connection && (navigator.connection.saveData || /(^|-)2g$/.test(navigator.connection.effectiveType || ''));
  let ctl = null, finished = false, leaving = false, siteStarted = false, timer = 0;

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
    intro.classList.add('done');
    setTimeout(() => { ctl?.dispose(); intro.remove(); }, 1300);
  }

  // high-quality still (rendered from the same GLB) + the same logo reveal, no WebGL needed
  function fallback() {
    if (finished) return; ctl?.stop(); intro.classList.add('fallback', 'logo-on');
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
      clearTimeout(timer); ctl = c; intro.classList.add('live');
      if (new URLSearchParams(location.search).has('seek')) { window.__intro = { seek: t => c.seek(t, { logo, onProgress: x => { if (x >= 5) intro.classList.add('logo-on'); else intro.classList.remove('logo-on'); } }) }; return; }   // debug: freeze on a frame
      c.play({
        logo,
        onProgress: t => { if (t >= 5 && !intro.classList.contains('logo-on')) intro.classList.add('logo-on'); if (t >= 6) leave(); },
        onDone: finish
      });
    } catch (err) { console.warn('3D intro unavailable, using still fallback', err); fallback(); }
  }

  $('skip').addEventListener('click', () => { ctl?.stop(); finish(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') { ctl?.stop(); finish(); } });
  // lazy: let the page paint first
  const go = () => 'requestIdleCallback' in window ? requestIdleCallback(boot, { timeout: 600 }) : setTimeout(boot, 120);
  document.readyState === 'complete' ? go() : addEventListener('load', go, { once: true });
})();
