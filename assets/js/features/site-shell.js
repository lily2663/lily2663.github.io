import { readStorage, writeStorage } from './storage.js';

export function initSiteShell({ root, siteHeader }) {
  // Debounced header clearance sync: avoid mutating :root on every frame of
  // the masthead collapse/expand animation (prevents 29x full-doc style recalcs).
  let lastClearance = 0;
  let clearanceTimer = 0;
  const commitHeaderClearance = () => {
    clearTimeout(clearanceTimer);
    clearanceTimer = 0;
    if (!siteHeader) return;
    const next = Math.ceil(siteHeader.getBoundingClientRect().height) + 16;
    if (next === lastClearance) return;
    lastClearance = next;
    root.style.setProperty('--header-clearance', `${next}px`);
  };
  const scheduleHeaderClearance = () => {
    clearTimeout(clearanceTimer);
    clearanceTimer = setTimeout(commitHeaderClearance, 190);
  };
  commitHeaderClearance();
  if (siteHeader) {
    siteHeader.addEventListener('transitionend', (e) => {
      if (e.propertyName === 'grid-template-rows') commitHeaderClearance();
    });
    if ('ResizeObserver' in window) new ResizeObserver(scheduleHeaderClearance).observe(siteHeader);
    else addEventListener('resize', scheduleHeaderClearance, { passive: true });
  }

  const themeButton = document.querySelector('#theme-toggle');
  const backgroundVideos = [...document.querySelectorAll('.site-background-video')];
  const staticBackgroundPreferred = matchMedia('(prefers-reduced-motion: reduce)').matches
    || Boolean((navigator.connection || navigator.mozConnection || navigator.webkitConnection)?.saveData);
  const syncBackgroundVideos = () => {
    const dark = root.dataset.theme === 'dark';
    backgroundVideos.forEach((video) => {
      const active = dark ? video.classList.contains('site-background-video--night') : video.classList.contains('site-background-video--day');
      if (active && !document.hidden && !staticBackgroundPreferred) video.play().catch(() => {});
      else video.pause();
    });
  };
  syncBackgroundVideos();
  document.addEventListener('visibilitychange', syncBackgroundVideos);

  if (location.hash.startsWith('#/')) {
    const parts = location.hash.slice(2).split('/').filter(Boolean);
    const route = parts.shift();
    let target = '';
    if (route === 'post' && parts.length) {
      try {
        const routes = JSON.parse(document.querySelector('#legacy-hash-routes')?.textContent || '{}');
        target = routes[decodeURIComponent(parts.join('/'))] || '';
      } catch {}
    } else if (route === 'tag' && parts.length) target = `/tags/${encodeURIComponent(decodeURIComponent(parts.join('/')))}/`;
    else if (route === 'tags') target = '/tags/';
    else if (route === 'about') target = '/about/';
    else if (route === 'links') target = '/links/';
    else if (!route || route === 'home') target = '/';
    if (target) location.replace(target);
  }

  const splash = document.querySelector('#welcome-splash');
  if (splash && !readStorage('sessionStorage', 'lily-welcomed')) {
    let dismissed = false;
    const previousActiveElement = document.activeElement;
    splash.hidden = false;
    document.body.classList.add('splash-active');
    splash.querySelector('#welcome-enter')?.focus({ preventScroll: true });

    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      writeStorage('sessionStorage', 'lily-welcomed', '1');
      // Only activate reveal transition during the 460ms handoff — NEVER leave
      // a permanent transition on body:not(.splash-active) main (which slowed every PJAX click!)
      document.body.classList.add('splash-revealing');
      document.body.classList.remove('splash-active');
      splash.classList.add('hidden');
      if (previousActiveElement instanceof HTMLElement && previousActiveElement !== document.body && previousActiveElement.isConnected) {
        previousActiveElement.focus({ preventScroll: true });
      }
      // Remove splash from compositor & clean temporary reveal class promptly
      setTimeout(() => {
        splash.style.display = 'none';
        document.body.classList.remove('splash-active', 'splash-revealing');
      }, 500);
    };
    splash.querySelector('#welcome-enter')?.addEventListener('click', dismiss);
    splash.addEventListener('click', (event) => { if (event.target === splash) dismiss(); });
    document.addEventListener('keydown', dismiss, { once: true });
  }

  const applyTheme = (theme, event) => {
    const swap = () => {
      root.dataset.theme = theme;
      writeStorage('localStorage', 'blog-theme', theme);
      if (themeButton) themeButton.setAttribute('aria-label', theme === 'dark' ? '切换到日间模式' : '切换到夜间模式');
      syncBackgroundVideos();
    };
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      swap();
      return;
    }
    const rect = themeButton?.getBoundingClientRect();
    const x = event?.clientX ?? (rect ? rect.left + rect.width / 2 : innerWidth - 40);
    const y = event?.clientY ?? (rect ? rect.top + rect.height / 2 : 40);
    root.classList.add('theme-vt');
    const transition = document.startViewTransition(swap);
    transition.ready.then(() => {
      const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 480, easing: 'cubic-bezier(0.3, 0, 0.15, 1)', pseudoElement: '::view-transition-new(root)', fill: 'forwards' }
      );
    });
    transition.finished.finally(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-vt')));
    });
  };

  if (themeButton) {
    themeButton.setAttribute('aria-label', root.dataset.theme === 'dark' ? '切换到日间模式' : '切换到夜间模式');
    themeButton.addEventListener('click', (event) => applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', event));
  }
}
