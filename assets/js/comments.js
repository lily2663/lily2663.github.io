// Article-only Comments Loader (Giscus + PJAX + Theme Sync + Lazy Mount)
(() => {
  const host = document.querySelector('#comment-container');
  if (!host || host.dataset.commentMounted === '1') return;

  const provider = host.dataset.commentProvider || '';
  if (provider !== 'giscus') return;

  host.dataset.commentMounted = '1';
  const mount = host.querySelector('.giscus-mount') || host;
  const giscusTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'transparent_dark' : 'light');

  const syncIframeTheme = () => {
    const iframe = host.querySelector('iframe.giscus-frame');
    if (!iframe?.contentWindow) return;
    iframe.contentWindow.postMessage(
      { giscus: { setConfig: { theme: giscusTheme() } } },
      'https://giscus.app'
    );
  };

  let injected = false;
  const loadGiscus = () => {
    if (injected || !host.isConnected) return;
    injected = true;
    mount.replaceChildren();
    const s = document.createElement('script');
    s.src = 'https://giscus.app/client.js';
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.setAttribute('data-repo', host.dataset.repo || '');
    s.setAttribute('data-repo-id', host.dataset.repoId || '');
    s.setAttribute('data-category', host.dataset.category || 'Announcements');
    s.setAttribute('data-category-id', host.dataset.categoryId || '');
    s.setAttribute('data-mapping', host.dataset.mapping || 'pathname');
    s.setAttribute('data-strict', host.dataset.strict || '1');
    s.setAttribute('data-reactions-enabled', host.dataset.reactionsEnabled || '1');
    s.setAttribute('data-emit-metadata', host.dataset.emitMetadata || '0');
    s.setAttribute('data-input-position', host.dataset.inputPosition || 'top');
    s.setAttribute('data-theme', giscusTheme());
    s.setAttribute('data-lang', host.dataset.lang || 'zh-CN');
    s.setAttribute('data-loading', 'lazy');
    mount.append(s);
  };

  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io?.disconnect();
        io = null;
        loadGiscus();
      }
    }, { rootMargin: '360px 0px' });
    io.observe(host);
  } else {
    loadGiscus();
  }

  const themeObserver = new MutationObserver(syncIframeTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  document.addEventListener('lily:before-page-swap', () => {
    io?.disconnect();
    themeObserver.disconnect();
  }, { once: true });
})();
