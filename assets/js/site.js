import { attachPixelSprite } from './features/pixel-sprite.js';
import { initSiteShell } from './features/site-shell.js';
import { buildArticleToc, enhanceArticleBody, ensureHeadingIds, installArticleLightbox } from './features/article.js';
import { installPjaxNavigation } from './features/pjax.js';
import { createPostSearch } from './features/search.js';
import { installOfflineCache } from './features/offline.js';
import { setupDrawerPagination } from './features/drawers.js';
import { installSubscriptionCopy } from './features/subscription.js';

(() => {
  'use strict';
  const root = document.documentElement;
  const siteHeader = document.querySelector('.site-header');
  initSiteShell({ root, siteHeader });
  const topButton = document.querySelector('#to-top');
  const progress = document.querySelector('#reading-progress');
  let articleBody = null;
  let articleToc = null;
  let articleHeadings = [];
  let tocLinks = [];
  let isArticlePage = false;
  let maxScroll = 0;
  let activeTocId = '';

  const scheduleFrame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 0));
  const measureScrollBounds = () => {
    maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  };
  const refreshScrollMetrics = () => {
    measureScrollBounds();
    onScroll();
  };
  if ('ResizeObserver' in window && document.body) {
    new ResizeObserver(refreshScrollMetrics).observe(document.body);
  }
  addEventListener('resize', refreshScrollMetrics, { passive: true });

  let scrollFrame = 0;
  let tocLastUpdate = 0;
  function updateScroll() {
    scrollFrame = 0;
    const pct = maxScroll > 0 ? Math.min(1, Math.max(0, scrollY / maxScroll)) : 0;
    if (progress) {
      progress.style.transform = `scaleX(${pct})`;
      progress.classList.toggle('show', isArticlePage && pct > 0.02);
    }
    if (topButton) topButton.classList.toggle('show', scrollY > 500);
    if (articleHeadings.length && tocLinks.length) {
      const now = performance.now();
      if (!tocLastUpdate || now - tocLastUpdate >= 80) {
        tocLastUpdate = now;
        updateTocActive();
      }
    }
  }
  function onScroll() { if (!scrollFrame) scrollFrame = scheduleFrame(updateScroll); }
  addEventListener('scroll', onScroll, { passive: true });
  topButton?.addEventListener('click', () => {
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  });

  const postSearch = createPostSearch({ attachPixelSprite });

  installArticleLightbox();

  const tocHeadings = ensureHeadingIds;

  function updateTocActive() {
    if (!articleBody || !articleToc || !articleHeadings.length || !tocLinks.length) return;
    let current = '';
    const threshold = (siteHeader?.offsetHeight || 64) + 20;
    for (const heading of articleHeadings) {
      if (heading.getBoundingClientRect().top <= threshold) current = heading.id;
      else break;
    }
    if (current === activeTocId) return;
    activeTocId = current;
    const targetHref = `#${current}`;
    for (const link of tocLinks) {
      const active = link.getAttribute('href') === targetHref;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }

  function setupTocSpy(body, toc) {
    articleBody = body || null;
    articleToc = toc || null;
    articleHeadings = body ? tocHeadings(body) : [];
    tocLinks = toc ? Array.from(toc.querySelectorAll('.toc-link')) : [];
    activeTocId = '';
    tocLastUpdate = 0;
    measureScrollBounds();
    updateTocActive();
    // Protected articles unhide their layout right after setupTocSpy(); re-sync once visible.
    scheduleFrame(() => {
      activeTocId = '';
      tocLastUpdate = 0;
      measureScrollBounds();
      updateScroll();
    });
  }

  window.LilyArticle = Object.freeze({ enhance: enhanceArticleBody, buildToc: buildArticleToc, setupTocSpy });

  function initPage() {
    tocLastUpdate = 0;
    activeTocId = '';
    isArticlePage = Boolean(document.querySelector('article.article[data-lily-page-kind="article"]'));
    postSearch.refreshPageBindings();
    document.querySelectorAll('.article-body').forEach(enhanceArticleBody);
    articleBody = document.querySelector('.article-body:not([data-protected-body])');
    articleHeadings = articleBody ? tocHeadings(articleBody) : [];
    articleToc = document.querySelector('.toc-wrap:not([data-protected-toc]) .toc');
    if (articleBody && articleToc) {
      window.LilyArticle.buildToc(articleBody, articleToc);
      tocLinks = Array.from(articleToc.querySelectorAll('.toc-link'));
    } else {
      tocLinks = [];
    }
    document.querySelectorAll('.front-grid .post-item').forEach(attachPixelSprite);
    setupDrawerPagination();
    document.dispatchEvent(new CustomEvent('lily:page-ready'));
    measureScrollBounds();
    updateScroll();
  }

  const { flashFade } = installPjaxNavigation({ initPage, updateScroll });

  installOfflineCache();
  installSubscriptionCopy();

  initPage();
  flashFade();
})();
