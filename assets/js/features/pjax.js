function syncPageMetadata(newDoc) {
  if (!document.head || !newDoc.head) return;
  const selector = [
    'link[rel="canonical"]',
    'link[rel="alternate"][type="application/rss+xml"]',
    'meta[name="description"]',
    'meta[name="robots"]',
    'meta[property^="og:"]',
    'meta[property^="article:"]',
    'meta[name^="twitter:"]',
    'script[type="application/ld+json"]',
  ].join(',');
  document.head.querySelectorAll(selector).forEach((node) => node.remove());
  document.head.append(...Array.from(newDoc.head.querySelectorAll(selector), (node) => node.cloneNode(true)));
}

export function installPjaxNavigation({ initPage, updateScroll }) {
  const root = document.documentElement;
  const app = document.getElementById('app');
  const navigationProgress = document.querySelector('#navigation-progress');
  let navToken = 0;
  let navAbort = null;
  let navProgressTimer = 0;
  let navProgressFadeTimer = 0;
  let navProgressFrame = 0;
  const pageCache = new Map();
  const prefetched = new Set();
  const pendingPrefetch = new WeakMap();
  let fadeTimer = 0;
  let pathKey = location.pathname + location.search;

  const scheduleFrame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 0));
  const cancelFrame = (id) => {
    if (!id) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
    else clearTimeout(id);
  };
  const decodeHashId = (hash) => {
    if (!hash) return '';
    const raw = hash.startsWith('#') ? hash.slice(1) : hash;
    try { return decodeURIComponent(raw); } catch { return raw; }
  };

  document.addEventListener('lily:search-url-change', () => {
    pathKey = location.pathname + location.search;
  });

  history.scrollRestoration = 'manual';

  function syncPageScripts(newDoc) {
    const rerun = /\/js\/(comments|protected)\./;
    Array.from(newDoc.scripts).forEach((script) => {
      if (!script.src || !rerun.test(script.src)) return;
      document.querySelector(`script[src="${script.src}"]`)?.remove();
      const clone = document.createElement('script');
      clone.src = script.src;
      document.body.append(clone);
    });
  }

  function syncNav(pathname) {
    document.querySelectorAll('.nav a').forEach((link) => {
      if (new URL(link.href, location.href).pathname === pathname) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function pageKey(input) {
    const url = new URL(input, location.href);
    return `${url.pathname}${url.search}`;
  }

  function fetchPage(input, signal) {
    const key = pageKey(input);
    const cached = pageCache.get(key);
    if (cached && !cached.signal?.aborted) {
      // Touch LRU position
      pageCache.delete(key);
      pageCache.set(key, cached);
      return cached.promise;
    }
    const entry = { signal, ready: false };
    entry.promise = fetch(input, { signal, credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then((html) => {
        entry.signal = undefined;
        entry.ready = true;
        return html;
      })
      .catch((error) => {
        if (pageCache.get(key) === entry) pageCache.delete(key);
        throw error;
      });
    pageCache.set(key, entry);
    while (pageCache.size > 24) {
      const oldest = pageCache.keys().next().value;
      pageCache.delete(oldest);
      prefetched.delete(oldest);
    }
    return entry.promise;
  }

  function beginNavigation() {
    clearTimeout(navProgressTimer);
    clearTimeout(navProgressFadeTimer);
    cancelFrame(navProgressFrame);
    navProgressTimer = 0;
    navProgressFadeTimer = 0;
    navProgressFrame = 0;
    clearTimeout(fadeTimer);
    app.classList.remove('leaving', 'fade');
    root.classList.add('is-navigating');
    app.setAttribute('aria-busy', 'true');
    if (!navigationProgress) return;
    navigationProgress.classList.remove('active', 'complete', 'fading');
    // Force a clean style flush so consecutive or cached clicks restart smoothly from scaleX(0)
    void navigationProgress.offsetWidth;
    navigationProgress.classList.add('active');
  }

  function completeNavigation(token, { immediate = false } = {}) {
    if (token !== navToken) return;
    clearTimeout(navProgressTimer);
    clearTimeout(navProgressFadeTimer);
    cancelFrame(navProgressFrame);
    navProgressTimer = 0;
    navProgressFadeTimer = 0;
    navProgressFrame = 0;
    app.removeAttribute('aria-busy');
    root.classList.remove('is-navigating');
    if (!navigationProgress) return;
    if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      navigationProgress.classList.remove('active', 'complete', 'fading');
      return;
    }
    if (!navigationProgress.classList.contains('active')) {
      navigationProgress.classList.remove('complete', 'fading');
      return;
    }
    // Wait one animation frame so even 0ms cached clicks paint the sweep start
    // before gliding cleanly to scaleX(1) over 180ms, then fading out without snapping.
    navProgressFrame = scheduleFrame(() => {
      navProgressFrame = 0;
      if (token !== navToken) return;
      navigationProgress.classList.add('complete');
      navProgressTimer = setTimeout(() => {
        navProgressTimer = 0;
        if (token !== navToken) return;
        navigationProgress.classList.add('fading');
        navProgressFadeTimer = setTimeout(() => {
          navProgressFadeTimer = 0;
          if (token !== navToken) return;
          navigationProgress.classList.remove('active', 'complete', 'fading');
        }, 200);
      }, 180);
    });
  }

  function cancelPendingNavigation() {
    if (!navAbort) return;
    const token = ++navToken;
    navAbort.abort();
    navAbort = null;
    app.classList.remove('leaving');
    completeNavigation(token, { immediate: true });
  }

  function flashFade() {
    clearTimeout(fadeTimer);
    app.classList.remove('fade');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    void app.offsetWidth;
    app.classList.add('fade');
    fadeTimer = setTimeout(() => {
      if (!app.classList.contains('leaving')) app.classList.remove('fade');
    }, 170);
  }

  async function pjaxNavigate(url, { push = true, restore = 0 } = {}) {
    const token = ++navToken;
    navAbort?.abort();
    navAbort = new AbortController();
    beginNavigation();

    let doc;
    try {
      const html = await fetchPage(url, navAbort.signal);
      doc = new DOMParser().parseFromString(html, 'text/html');
      if (!doc.getElementById('app')) throw new Error('no app container');
    } catch (error) {
      if (token !== navToken) return;
      navAbort = null;
      completeNavigation(token, { immediate: true });
      if (error.name === 'AbortError') return;
      location.href = url;
      return;
    }
    if (token !== navToken) return;

    // Zero artificial 140ms dead wait: swap immediately on the next paint!
    if (push) history.replaceState({ scroll: scrollY }, '', location.href);
    app.classList.remove('leaving');
    document.dispatchEvent(new CustomEvent('lily:before-page-swap'));
    app.replaceChildren(...doc.getElementById('app').childNodes);
    document.title = doc.title;
    syncPageMetadata(doc);

    if (push) history.pushState({ scroll: 0 }, '', url);
    const navigated = new URL(url, location.href);
    pathKey = navigated.pathname + navigated.search;
    scrollTo(0, push ? 0 : restore);
    syncNav(navigated.pathname);

    // Run initPage synchronously BEFORE the first frame paints so header collapse,
    // TOC, waveforms, and /games/ mount with ZERO visual pop-in or 300ms idle delay.
    navAbort = null;
    initPage();
    flashFade();
    app.focus({ preventScroll: true });

    if (push && navigated.hash) {
      const anchorId = decodeHashId(navigated.hash);
      const anchor = anchorId ? document.getElementById(anchorId) : null;
      anchor?.scrollIntoView({ block: 'start' });
    }

    completeNavigation(token);

    // Only defer secondary scripts (comments / protected runtime) by one micro-slice
    scheduleFrame(() => {
      if (token !== navToken) return;
      syncPageScripts(doc);
    });
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download') || link.hasAttribute('data-no-pjax')) return;
    const href = link.getAttribute('href') || '';
    if (/^(mailto:|tel:|javascript:)/.test(href)) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || /\.(?:xml|rss|atom)$/i.test(url.pathname)) return;

    if (url.pathname === location.pathname && url.search === location.search) {
      if (url.hash) {
        const anchorId = decodeHashId(url.hash);
        const anchorTarget = anchorId ? document.getElementById(anchorId) : null;
        if (anchorTarget) {
          event.preventDefault();
          cancelPendingNavigation();
          history.replaceState({ scroll: scrollY }, '', location.href);
          history.pushState({ anchor: url.hash }, '', url.href);
          anchorTarget.scrollIntoView();
        }
      }
      return;
    }

    event.preventDefault();
    void pjaxNavigate(url.href);
  });

  addEventListener('popstate', (event) => {
    if (location.pathname + location.search === pathKey) {
      cancelPendingNavigation();
      if (event.state?.anchor) {
        const anchorId = decodeHashId(event.state.anchor);
        if (anchorId) document.getElementById(anchorId)?.scrollIntoView();
      } else if (typeof event.state?.scroll === 'number') {
        scrollTo(0, event.state.scroll);
      }
      updateScroll();
      return;
    }
    void pjaxNavigate(location.href, { push: false, restore: event.state?.scroll || 0 });
  });

  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const coarsePointer = matchMedia('(pointer: coarse)').matches;
  const canPrefetch = document.body.dataset.prefetch !== 'false'
    && !connection?.saveData
    && !/2g/.test(connection?.effectiveType || '');

  function prefetch(link) {
    if (!canPrefetch || !link || link.target || link.hasAttribute('download') || link.hasAttribute('data-no-pjax')) return;
    const href = link.getAttribute('href') || '';
    if (/^(mailto:|tel:|javascript:|#)/.test(href)) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || /\.(?:xml|rss|atom)$/i.test(url.pathname) || (url.pathname === location.pathname && url.search === location.search) || url.hash) return;
    const key = `${url.pathname}${url.search}`;
    if (prefetched.has(key)) return;
    prefetched.add(key);
    void fetchPage(url.href).catch(() => prefetched.delete(key));
  }

  function schedulePrefetch(link, delay = 40) {
    if (!canPrefetch || !link || pendingPrefetch.has(link)) return;
    if (delay <= 0) {
      prefetch(link);
      return;
    }
    const timer = setTimeout(() => {
      pendingPrefetch.delete(link);
      prefetch(link);
    }, delay);
    pendingPrefetch.set(link, timer);
  }

  // Start fetching immediately on pointerdown (desktop mouse/pen only; skip touch so scrolling never prefetches)
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch' || (event.button && event.button !== 0)) return;
    const link = event.target.closest('a[href]');
    if (link) schedulePrefetch(link, 0);
  }, { capture: true, passive: true });

  // Fast hover prefetch on desktop (40ms instead of 120ms)
  if (!coarsePointer) {
    document.addEventListener('pointerover', (event) => {
      const link = event.target.closest('a[href]');
      if (!link || (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) return;
      schedulePrefetch(link, 40);
    }, { capture: true, passive: true });

    document.addEventListener('pointerout', (event) => {
      const link = event.target.closest('a[href]');
      if (!link || (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) return;
      const timer = pendingPrefetch.get(link);
      if (timer) {
        clearTimeout(timer);
        pendingPrefetch.delete(link);
      }
    }, { capture: true, passive: true });
  }

  document.addEventListener('focusin', (event) => schedulePrefetch(event.target.closest('a[href]'), 0));

  // Warm-cache primary nav routes during idle time on desktop (instant 0ms switching between main sections)
  if (canPrefetch && !coarsePointer) {
    const warmNav = () => {
      const links = [...document.querySelectorAll('.site-header .nav a[href]')];
      let idx = 0;
      const step = () => {
        if (idx >= links.length) return;
        prefetch(links[idx++]);
        if (idx < links.length) {
          if ('requestIdleCallback' in window) requestIdleCallback(step, { timeout: 1500 });
          else setTimeout(step, 180);
        }
      };
      step();
    };
    if ('requestIdleCallback' in window) requestIdleCallback(warmNav, { timeout: 2200 });
    else setTimeout(warmNav, 1200);
  }

  return { flashFade };
}
