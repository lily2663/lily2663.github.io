// Lahai-Roi Blocks (拉海洛方块 · 无尽模式) + Games Arcade Hub Controller
// - 8x8 drag-and-drop & click-to-place block puzzle with local sprites & BGM (《方块的世界》)
// - Bulletproof PJAX & instant mount via MutationObserver + lily:page-ready + shared sprite cache

(() => {
  if (window.__lilyLahaiV2Bound) return;
  window.__lilyLahaiV2Bound = true;

  const GRID = 8;
  const CELL = 56; // 8 * 56 = 448px crisp HiDPI board
  const ASSET_BASE = '/assets/games/lahai-blocks/';
  const DEFAULT_BGM = '/assets/audio/world-in-blocks.mp3';
  const BEST_KEY = 'lily-lahai-endless-best-v2';

  const FALLBACK_COLORS = ['#6b7480', '#45c7b5', '#58b4eb', '#e8cf94', '#a78bfa', '#f2788f', '#52d69a'];

  const SHAPE_POOL = [
    { w: 2,  m: [[1]] },
    { w: 7,  m: [[1, 1]] },
    { w: 7,  m: [[1], [1]] },
    { w: 9,  m: [[1, 1, 1]] },
    { w: 9,  m: [[1], [1], [1]] },
    { w: 8,  m: [[1, 1, 1, 1]] },
    { w: 8,  m: [[1], [1], [1], [1]] },
    { w: 4,  m: [[1, 1, 1, 1, 1]] },
    { w: 4,  m: [[1], [1], [1], [1], [1]] },
    { w: 10, m: [[1, 1], [1, 1]] },
    { w: 6,  m: [[1, 1, 1], [1, 1, 1]] },
    { w: 6,  m: [[1, 1], [1, 1], [1, 1]] },
    { w: 5,  m: [[1, 1, 1], [1, 1, 1], [1, 1, 1]] },
    { w: 8,  m: [[1, 0], [1, 1]] },
    { w: 8,  m: [[0, 1], [1, 1]] },
    { w: 7,  m: [[1, 0, 0], [1, 1, 1]] },
    { w: 7,  m: [[0, 0, 1], [1, 1, 1]] },
    { w: 6,  m: [[1, 0, 0], [1, 0, 0], [1, 1, 1]] },
    { w: 7,  m: [[0, 1, 0], [1, 1, 1]] },
    { w: 6,  m: [[0, 1, 1], [1, 1, 0]] },
    { w: 6,  m: [[1, 1, 0], [0, 1, 1]] },
  ];
  const TOTAL_WEIGHT = SHAPE_POOL.reduce((s, p) => s + p.w, 0);

  function rotateCW(m) {
    const H = m.length, W = m[0].length;
    return Array.from({ length: W }, (_, r) => Array.from({ length: H }, (_, c) => m[H - 1 - c][r]));
  }

  function trimMatrix(m) {
    return m.map((r) => r.slice());
  }

  function pickRandomShape() {
    let r = Math.random() * TOTAL_WEIGHT;
    for (const item of SHAPE_POOL) {
      r -= item.w;
      if (r <= 0) {
        let m = trimMatrix(item.m);
        const turns = Math.floor(Math.random() * 4);
        for (let i = 0; i < turns; i++) m = rotateCW(m);
        return m;
      }
    }
    return [[1, 1], [1, 1]];
  }

  // Idempotent shared sprite cache with incremental per-image redraw notifications
  const sprites = { bg: {}, icon: {}, started: false, listeners: new Set(), raf: 0 };
  function notifySprites() {
    if (sprites.raf) return;
    sprites.raf = requestAnimationFrame(() => {
      sprites.raf = 0;
      sprites.listeners.forEach((fn) => { try { fn(); } catch {} });
    });
  }
  function ensureSprites(onTick) {
    if (onTick) sprites.listeners.add(onTick);
    if (!sprites.started) {
      sprites.started = true;
      for (let i = 0; i <= 6; i++) {
        const id = String(i).padStart(2, '0');
        const bgImg = new Image();
        bgImg.decoding = 'async';
        bgImg.onload = notifySprites;
        bgImg.onerror = notifySprites;
        bgImg.src = `${ASSET_BASE}SP_ItemColor${id}Bg.png`;
        sprites.bg[i] = bgImg;

        const icImg = new Image();
        icImg.decoding = 'async';
        icImg.onload = notifySprites;
        icImg.onerror = notifySprites;
        icImg.src = `${ASSET_BASE}SP_ItemColor${id}Icon.png`;
        sprites.icon[i] = icImg;
      }
    }
    notifySprites();
    return () => { if (onTick) sprites.listeners.delete(onTick); };
  }

  function drawTile(ctx, x, y, size, colorIdx, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const bg = sprites.bg[colorIdx];
    const ic = sprites.icon[colorIdx];
    if (bg && bg.complete && bg.naturalWidth > 0) {
      ctx.drawImage(bg, x + 1, y + 1, size - 2, size - 2);
      if (ic && ic.complete && ic.naturalWidth > 0) {
        const pad = Math.round(size * 0.16);
        ctx.drawImage(ic, x + pad, y + pad, size - pad * 2, size - pad * 2);
      }
    } else {
      ctx.fillStyle = FALLBACK_COLORS[colorIdx] || FALLBACK_COLORS[1];
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + 3, y + 3, size - 6, 4);
    }
    ctx.restore();
  }

  // Shared BGM + Tactile SFX Engine
  const sfx = {
    ctx: null,
    enabled: true,
    volume: 0.45,
    bgm: null,
    ensureCtx() {
      if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    },
    play(kind) {
      if (!this.enabled) return;
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const tone = (f, d, type = 'triangle', gain = 0.09, delay = 0) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.setValueAtTime(f, now + delay);
        g.gain.setValueAtTime(gain * this.volume, now + delay);
        g.gain.exponentialRampToValueAtTime(0.0001, now + delay + d);
        o.connect(g).connect(ctx.destination);
        o.start(now + delay); o.stop(now + delay + d);
      };
      if (kind === 'pick') tone(420, 0.045, 'sine', 0.06);
      else if (kind === 'rotate') tone(580, 0.06, 'sine', 0.07);
      else if (kind === 'place') tone(220, 0.075, 'triangle', 0.12);
      else if (kind === 'clear') {
        tone(523.25, 0.13, 'triangle', 0.12, 0);
        tone(659.25, 0.13, 'triangle', 0.12, 0.05);
        tone(783.99, 0.18, 'triangle', 0.13, 0.10);
      } else if (kind === 'mega') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.22, 'sine', 0.14, i * 0.055));
      } else if (kind === 'over') {
        tone(260, 0.22, 'sawtooth', 0.08, 0);
        tone(175, 0.36, 'sawtooth', 0.08, 0.16);
      }
    },
    syncUi(playing, statusEl, cardEl, label) {
      if (cardEl) cardEl.classList.toggle('is-playing', Boolean(playing));
      if (statusEl && label) statusEl.textContent = label;
    },
    startBgm(url, statusEl, cardEl) {
      if (!url) return;
      if (!this.bgm || this.bgm.dataset.src !== url) {
        this.stopBgm();
        const a = new Audio(url);
        a.loop = true;
        a.volume = this.volume;
        a.dataset.src = url;
        this.bgm = a;
      }
      this.bgm.play()
        .then(() => this.syncUi(true, statusEl, cardEl, '播放中'))
        .catch(() => this.syncUi(false, statusEl, cardEl, '点击播放'));
    },
    toggleBgm(url, statusEl, cardEl) {
      if (this.bgm && !this.bgm.paused) {
        this.bgm.pause();
        this.syncUi(false, statusEl, cardEl, '已暂停');
      } else {
        this.startBgm(url, statusEl, cardEl);
      }
    },
    stopBgm(statusEl, cardEl) {
      if (this.bgm) { this.bgm.pause(); this.bgm.currentTime = 0; }
      this.syncUi(false, statusEl, cardEl, '待机');
    },
    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.bgm) this.bgm.volume = this.volume;
    },
  };

  let activeCleanup = null;

  function initGamesHub() {
    const hub = document.querySelector('[data-games-hub]');
    if (!hub || hub.dataset.bound === '1') return;
    hub.dataset.bound = '1';
    const tabs = [...hub.querySelectorAll('[data-game-select]')];
    const panels = [...hub.querySelectorAll('[data-game-panel]')];
    const select = (id) => {
      tabs.forEach((t) => {
        const active = t.dataset.gameSelect === id;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      panels.forEach((p) => {
        const active = p.dataset.gamePanel === id;
        p.hidden = !active;
        if (active) {
          const iframe = p.querySelector('iframe[data-lazy-src]');
          if (iframe && !iframe.src) iframe.src = iframe.dataset.lazySrc;
        }
      });
      document.dispatchEvent(new CustomEvent('lily:game-switched', { detail: { id } }));
    };
    tabs.forEach((t) => t.addEventListener('click', () => select(t.dataset.gameSelect)));
  }

  function mountLahai(root) {
    if (!root || root.dataset.mounted === '1') return;
    root.dataset.mounted = '1';

    const boardCanvas = root.querySelector('[data-lb-board]');
    if (!boardCanvas) return;
    const ctx = boardCanvas.getContext('2d');
    const slotEls = [0, 1, 2].map((i) => root.querySelector(`[data-lb-slot="${i}"]`));
    const pieceCanvases = [0, 1, 2].map((i) => root.querySelector(`[data-lb-piece="${i}"]`));
    const scoreEl = root.querySelector('[data-lb-score]');
    const bestEl = root.querySelector('[data-lb-best]');
    const scoreMobileEl = root.querySelector('[data-lb-score-m]');
    const bestMobileEl = root.querySelector('[data-lb-best-m]');
    const comboMobileEl = root.querySelector('[data-lb-combo-m]');
    const clearsEl = root.querySelector('[data-lb-clears]');
    const comboEl = root.querySelector('[data-lb-combo]');
    const maxComboEl = root.querySelector('[data-lb-maxcombo]');
    const msText = root.querySelector('[data-lb-milestone-text]');
    const msBar = root.querySelector('[data-lb-milestone-bar]');
    const callout = root.querySelector('[data-lb-callout]');
    const calloutImg = root.querySelector('[data-lb-callout-img]');
    const calloutText = root.querySelector('[data-lb-callout-text]');
    const overEl = root.querySelector('[data-lb-gameover]');
    const overSummary = root.querySelector('[data-lb-gameover-summary]');
    const bgmStatus = root.querySelector('[data-lb-bgm-status]');
    const bgmCard = root.querySelector('[data-lb-bgm-card]');
    const volVal = root.querySelector('[data-lb-vol-val]');
    const bgmUrl = root.dataset.bgmUrl || DEFAULT_BGM;

    const state = {
      mode: root.dataset.defaultMode || 'reversal',
      damagedCount: 0,
      board: [],
      tray: [null, null, null],
      selected: -1,
      hoverCell: null,
      dragging: null,
      score: 0,
      clears: 0,
      combo: 0,
      maxCombo: 0,
      burstCells: [],
      burstRaf: 0,
      bgmAutoStarted: false,
      gameOver: false,
    };

    const getBestMap = () => {
      try { return JSON.parse(localStorage.getItem(BEST_KEY) || '{}'); } catch { return {}; }
    };
    const bestKey = () => `${state.mode}_${state.damagedCount}`;
    const readBest = () => Number(getBestMap()[bestKey()]) || 0;
    const writeBest = (val) => {
      const m = getBestMap();
      if (val > (Number(m[bestKey()]) || 0)) {
        m[bestKey()] = val;
        try { localStorage.setItem(BEST_KEY, JSON.stringify(m)); } catch {}
      }
    };

    const canPlace = (m, r, c) => {
      for (let y = 0; y < m.length; y++) {
        for (let x = 0; x < m[y].length; x++) {
          if (!m[y][x]) continue;
          const nr = r + y, nc = c + x;
          if (nr < 0 || nr >= GRID || nc < 0 || nc >= GRID) return false;
          if (state.board[nr][nc] !== 0) return false;
        }
      }
      return true;
    };

    const canPieceFitAnywhere = (piece) => {
      if (!piece || piece.used) return false;
      const orientations = [piece.m];
      if (state.mode === 'reversal') {
        let cur = piece.m;
        for (let i = 0; i < 3; i++) { cur = rotateCW(cur); orientations.push(cur); }
      }
      for (const m of orientations) {
        for (let r = 0; r <= GRID - m.length; r++) {
          for (let c = 0; c <= GRID - m[0].length; c++) {
            if (canPlace(m, r, c)) return true;
          }
        }
      }
      return false;
    };

    const spawnTray = () => {
      for (let i = 0; i < 3; i++) {
        let m = pickRandomShape();
        if (i === 0) {
          for (let tries = 0; tries < 10; tries++) {
            if (canPieceFitAnywhere({ m, color: 1, used: false })) break;
            m = pickRandomShape();
          }
        }
        state.tray[i] = { m, color: 1 + Math.floor(Math.random() * 6), used: false };
      }
      state.selected = -1;
      renderTray();
    };

    const findPreviewClears = (m, r, c) => {
      if (!canPlace(m, r, c)) return { rows: [], cols: [] };
      const temp = state.board.map((row) => row.slice());
      for (let y = 0; y < m.length; y++) {
        for (let x = 0; x < m[y].length; x++) {
          if (m[y][x]) temp[r + y][c + x] = 1;
        }
      }
      const rows = [], cols = [];
      for (let y = 0; y < GRID; y++) if (temp[y].every((v) => v !== 0)) rows.push(y);
      for (let x = 0; x < GRID; x++) {
        let full = true;
        for (let y = 0; y < GRID; y++) if (temp[y][x] === 0) { full = false; break; }
        if (full) cols.push(x);
      }
      return { rows, cols };
    };

    const showCallout = (linesCleared, combo) => {
      let img = 'T_FloatGood.png';
      if (linesCleared >= 4) img = 'T_FloatUnbelievable.png';
      else if (linesCleared === 3) img = 'T_FloatExcellent.png';
      else if (linesCleared === 2) img = 'T_FloatGreat.png';
      else if (combo >= 2) img = 'T_FloatCombo.png';

      calloutImg.src = `${ASSET_BASE}${img}`;
      calloutText.textContent = combo >= 2 ? `COMBO ×${combo}` : `+${linesCleared} LINE${linesCleared > 1 ? 'S' : ''}`;
      callout.hidden = false;
      callout.style.animation = 'none';
      void callout.offsetWidth;
      callout.style.animation = '';
      clearTimeout(callout._t);
      callout._t = setTimeout(() => { callout.hidden = true; }, 960);
    };

    const syncHud = () => {
      const bestVal = Math.max(state.score, readBest());
      scoreEl.textContent = String(state.score);
      bestEl.textContent = String(bestVal);
      if (scoreMobileEl) scoreMobileEl.textContent = String(state.score);
      if (bestMobileEl) bestMobileEl.textContent = String(bestVal);
      if (comboMobileEl) comboMobileEl.textContent = String(state.combo);
      clearsEl.textContent = String(state.clears);
      comboEl.textContent = String(state.combo);
      maxComboEl.textContent = String(state.maxCombo);
      const pct = Math.min(100, (state.score / 9999) * 100);
      msBar.style.width = `${pct.toFixed(1)}%`;
      msText.textContent = state.score >= 9999 ? '9999+ ★ 已达成！' : `${state.score} / 9999`;
    };

    const renderTray = () => {
      for (let i = 0; i < 3; i++) {
        const piece = state.tray[i];
        const slotEl = slotEls[i];
        const pCanvas = pieceCanvases[i];
        if (!slotEl || !pCanvas) continue;
        const pCtx = pCanvas.getContext('2d');
        pCtx.clearRect(0, 0, 112, 112);

        const fits = piece && !piece.used && canPieceFitAnywhere(piece);
        slotEl.classList.toggle('is-used', !piece || piece.used);
        slotEl.classList.toggle('is-selected', state.selected === i && piece && !piece.used);
        slotEl.classList.toggle('is-unplayable', Boolean(piece && !piece.used && !fits));

        if (!piece || piece.used) continue;
        const m = piece.m;
        const rows = m.length, cols = m[0].length;
        const cellSz = Math.min(24, Math.floor(94 / Math.max(rows, cols)));
        const ox = Math.floor((112 - cols * cellSz) / 2);
        const oy = Math.floor((112 - rows * cellSz) / 2);
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            if (m[y][x]) drawTile(pCtx, ox + x * cellSz, oy + y * cellSz, cellSz, piece.color);
          }
        }
      }
    };

    const renderBoard = () => {
      ctx.fillStyle = '#090e15';
      ctx.fillRect(0, 0, GRID * CELL, GRID * CELL);

      for (let r = 0; r < GRID; r++) {
        for (let c = 0; c < GRID; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,255,255,0.036)' : 'rgba(255,255,255,0.02)';
          ctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
          ctx.strokeStyle = 'rgba(69, 199, 181, 0.13)';
          ctx.lineWidth = 1;
          ctx.strokeRect(c * CELL + 2.5, r * CELL + 2.5, CELL - 5, CELL - 5);
        }
      }

      for (let r = 0; r < GRID; r++) {
        for (let c = 0; c < GRID; c++) {
          const val = state.board[r][c];
          if (val === -1) drawTile(ctx, c * CELL, r * CELL, CELL, 0, 1);
          else if (val > 0) drawTile(ctx, c * CELL, r * CELL, CELL, val, 1);
        }
      }

      const activeIdx = state.dragging ? state.dragging.idx : state.selected;
      if (activeIdx >= 0 && state.tray[activeIdx] && !state.tray[activeIdx].used && state.hoverCell) {
        const piece = state.tray[activeIdx];
        const { r, c } = state.hoverCell;
        if (canPlace(piece.m, r, c)) {
          const { rows, cols } = findPreviewClears(piece.m, r, c);
          if (rows.length || cols.length) {
            ctx.fillStyle = 'rgba(232, 207, 148, 0.24)';
            for (const rr of rows) ctx.fillRect(0, rr * CELL, GRID * CELL, CELL);
            for (const cc of cols) ctx.fillRect(cc * CELL, 0, CELL, GRID * CELL);
          }
          for (let y = 0; y < piece.m.length; y++) {
            for (let x = 0; x < piece.m[y].length; x++) {
              if (piece.m[y][x]) {
                drawTile(ctx, (c + x) * CELL, (r + y) * CELL, CELL, piece.color, 0.58);
              }
            }
          }
        }
      }

      if (state.burstCells.length) {
        for (const b of state.burstCells) {
          const t = b.life / 220;
          const pad = Math.round((1 - t) * 14);
          drawTile(ctx, b.c * CELL + pad, b.r * CELL + pad, Math.max(4, CELL - pad * 2), b.color, t);
        }
      }
    };

    const tickBurst = () => {
      if (!state.burstCells.length) { state.burstRaf = 0; return; }
      for (const b of state.burstCells) b.life -= 16;
      state.burstCells = state.burstCells.filter((b) => b.life > 0);
      renderBoard();
      if (state.burstCells.length) state.burstRaf = requestAnimationFrame(tickBurst);
      else state.burstRaf = 0;
    };

    const checkGameOver = () => {
      const remaining = state.tray.filter((p) => p && !p.used);
      if (!remaining.length) return;
      const anyFits = remaining.some((p) => canPieceFitAnywhere(p));
      if (!anyFits) {
        state.gameOver = true;
        writeBest(state.score);
        syncHud();
        sfx.play('over');
        overSummary.textContent = `最终得分 ${state.score} · 消除 ${state.clears} 行/列 · 最高连击 ×${state.maxCombo}`;
        overEl.hidden = false;
      }
    };

    const placePiece = (idx, r, c) => {
      const piece = state.tray[idx];
      if (!piece || piece.used || !canPlace(piece.m, r, c)) return false;

      if (!state.bgmAutoStarted) {
        state.bgmAutoStarted = true;
        sfx.startBgm(bgmUrl, bgmStatus, bgmCard);
      }

      let cells = 0;
      for (let y = 0; y < piece.m.length; y++) {
        for (let x = 0; x < piece.m[y].length; x++) {
          if (piece.m[y][x]) {
            state.board[r + y][c + x] = piece.color;
            cells++;
          }
        }
      }
      piece.used = true;
      state.selected = -1;
      state.hoverCell = null;
      state.score += cells * 10;

      const fullRows = [], fullCols = [];
      for (let y = 0; y < GRID; y++) if (state.board[y].every((v) => v !== 0)) fullRows.push(y);
      for (let x = 0; x < GRID; x++) {
        let full = true;
        for (let y = 0; y < GRID; y++) if (state.board[y][x] === 0) { full = false; break; }
        if (full) fullCols.push(x);
      }

      const lineCount = fullRows.length + fullCols.length;
      if (lineCount > 0) {
        state.combo++;
        if (state.combo > state.maxCombo) state.maxCombo = state.combo;
        state.clears += lineCount;
        const clearSet = new Set();
        for (const rr of fullRows) for (let cc = 0; cc < GRID; cc++) clearSet.add(`${rr},${cc}`);
        for (const cc of fullCols) for (let rr = 0; rr < GRID; rr++) clearSet.add(`${rr},${cc}`);
        for (const key of clearSet) {
          const [rr, cc] = key.split(',').map(Number);
          if (state.board[rr][cc] > 0) {
            state.burstCells.push({ r: rr, c: cc, color: state.board[rr][cc], life: 220 });
            state.board[rr][cc] = 0;
          }
        }
        const bonus = 100 * lineCount * lineCount * (1 + (state.combo - 1) * 0.5);
        state.score += Math.round(bonus);
        sfx.play(lineCount >= 3 || state.combo >= 3 ? 'mega' : 'clear');
        try { navigator.vibrate?.(lineCount >= 2 ? [16, 24, 20] : 14); } catch {}
        showCallout(lineCount, state.combo);
        if (!state.burstRaf) state.burstRaf = requestAnimationFrame(tickBurst);
      } else {
        state.combo = 0;
        sfx.play('place');
        try { navigator.vibrate?.(8); } catch {}
      }

      writeBest(state.score);
      if (state.tray.every((p) => !p || p.used)) spawnTray();
      else renderTray();

      syncHud();
      renderBoard();
      checkGameOver();
      return true;
    };

    const rotateSlot = (idx) => {
      if (state.mode === 'classic' || state.gameOver) return;
      const piece = state.tray[idx];
      if (!piece || piece.used) return;
      piece.m = rotateCW(piece.m);
      sfx.play('rotate');
      renderTray();
      if (state.dragging && state.dragging.idx === idx) updateGhostCanvas(state.dragging.ghostEl, piece);
      renderBoard();
    };

    const resetGame = () => {
      state.board = Array.from({ length: GRID }, () => Array(GRID).fill(0));
      if (state.damagedCount > 0) {
        const spots = state.damagedCount === 4
          ? [[2, 2], [2, 5], [5, 2], [5, 5]]
          : [[1, 3], [1, 4], [3, 1], [4, 6], [6, 3], [6, 4]];
        for (const [rr, cc] of spots) state.board[rr][cc] = -1;
      }
      state.score = 0;
      state.clears = 0;
      state.combo = 0;
      state.maxCombo = 0;
      state.selected = -1;
      state.hoverCell = null;
      state.gameOver = false;
      overEl.hidden = true;
      root.dataset.mode = state.mode;
      spawnTray();
      syncHud();
      renderBoard();
    };

    const clientToGrid = (clientX, clientY, m, touchOffsetY = 0) => {
      const rect = boardCanvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const px = ((clientX - rect.left) / rect.width) * (GRID * CELL);
      const py = ((clientY - touchOffsetY - rect.top) / rect.height) * (GRID * CELL);
      const c = Math.round(px / CELL - m[0].length / 2);
      const r = Math.round(py / CELL - m.length / 2);
      if (r < -2 || r > GRID + 1 || c < -2 || c > GRID + 1) return null;
      return { r, c };
    };

    const updateGhostCanvas = (ghost, piece) => {
      const rect = boardCanvas.getBoundingClientRect();
      const dispCell = Math.max(24, Math.round(rect.width / GRID));
      ghost.width = piece.m[0].length * dispCell;
      ghost.height = piece.m.length * dispCell;
      const gCtx = ghost.getContext('2d');
      gCtx.clearRect(0, 0, ghost.width, ghost.height);
      for (let y = 0; y < piece.m.length; y++) {
        for (let x = 0; x < piece.m[y].length; x++) {
          if (piece.m[y][x]) drawTile(gCtx, x * dispCell, y * dispCell, dispCell, piece.color, 0.92);
        }
      }
    };

    slotEls.forEach((slotEl, idx) => {
      if (!slotEl) return;
      slotEl.addEventListener('pointerdown', (e) => {
        if (e.target.closest('[data-lb-rotate]')) return;
        if (e.button === 2) { e.preventDefault(); rotateSlot(idx); return; }
        const piece = state.tray[idx];
        if (!piece || piece.used || state.gameOver) return;
        if (!state.bgmAutoStarted) { state.bgmAutoStarted = true; sfx.startBgm(bgmUrl, bgmStatus, bgmCard); }
        e.preventDefault();
        state.selected = idx;
        sfx.play('pick');
        renderTray();

        const isTouch = e.pointerType === 'touch';
        const offsetY = isTouch ? 76 : 0;
        const ghost = document.createElement('canvas');
        ghost.className = 'lahai-drag-ghost';
        updateGhostCanvas(ghost, piece);
        ghost.style.left = `${e.clientX}px`;
        ghost.style.top = `${e.clientY - offsetY}px`;
        document.body.append(ghost);

        state.dragging = { idx, ghostEl: ghost, offsetY, startX: e.clientX, startY: e.clientY };
      });
      slotEl.addEventListener('contextmenu', (e) => { e.preventDefault(); rotateSlot(idx); });
    });

    const onPointerMove = (e) => {
      if (!state.dragging) return;
      const { idx, ghostEl, offsetY } = state.dragging;
      const piece = state.tray[idx];
      ghostEl.style.left = `${e.clientX}px`;
      ghostEl.style.top = `${e.clientY - offsetY}px`;
      state.hoverCell = piece ? clientToGrid(e.clientX, e.clientY, piece.m, offsetY) : null;
      renderBoard();
    };

    const onPointerUp = (e) => {
      if (!state.dragging) return;
      const { idx, ghostEl, offsetY, startX, startY } = state.dragging;
      ghostEl.remove();
      state.dragging = null;
      const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
      const piece = state.tray[idx];
      if (moved > 10 && piece && !piece.used) {
        const cell = clientToGrid(e.clientX, e.clientY, piece.m, offsetY);
        if (cell && canPlace(piece.m, cell.r, cell.c)) {
          placePiece(idx, cell.r, cell.c);
          return;
        }
      }
      state.hoverCell = null;
      renderBoard();
    };

    const onPointerCancel = () => {
      if (!state.dragging) return;
      state.dragging.ghostEl.remove();
      state.dragging = null;
      state.hoverCell = null;
      renderBoard();
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    boardCanvas.addEventListener('pointermove', (e) => {
      if (state.dragging || state.selected < 0) return;
      const piece = state.tray[state.selected];
      if (!piece || piece.used) return;
      state.hoverCell = clientToGrid(e.clientX, e.clientY, piece.m, 0);
      renderBoard();
    });
    boardCanvas.addEventListener('pointerleave', () => {
      if (!state.dragging) { state.hoverCell = null; renderBoard(); }
    });
    boardCanvas.addEventListener('click', (e) => {
      if (state.selected < 0 || state.gameOver) return;
      const piece = state.tray[state.selected];
      if (!piece || piece.used) return;
      const cell = clientToGrid(e.clientX, e.clientY, piece.m, 0);
      if (cell) placePiece(state.selected, cell.r, cell.c);
    });
    boardCanvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const idx = state.dragging ? state.dragging.idx : state.selected;
      if (idx >= 0) rotateSlot(idx);
    });

    const onKeyDown = (e) => {
      if (!root.isConnected || root.closest('[hidden]')) return;
      if (e.key === 'r' || e.key === 'R' || e.key === ' ') {
        const idx = state.dragging ? state.dragging.idx : state.selected;
        if (idx >= 0) { e.preventDefault(); rotateSlot(idx); }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    root.querySelectorAll('[data-lb-rotate]').forEach((btn) => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); rotateSlot(Number(btn.dataset.lbRotate)); });
    });
    root.querySelectorAll('[data-lb-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.lbMode;
        root.querySelectorAll('[data-lb-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
        resetGame();
      });
    });
    root.querySelectorAll('[data-lb-damaged]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.damagedCount = Number(btn.dataset.lbDamaged) || 0;
        root.querySelectorAll('[data-lb-damaged]').forEach((b) => b.classList.toggle('is-active', b === btn));
        resetGame();
      });
    });
    root.querySelectorAll('[data-lb-restart]').forEach((btn) => btn.addEventListener('click', resetGame));
    root.querySelector('[data-lb-bgm-toggle]')?.addEventListener('click', () => sfx.toggleBgm(bgmUrl, bgmStatus, bgmCard));
    root.querySelector('[data-lb-sfx-toggle]')?.addEventListener('click', (e) => {
      sfx.enabled = !sfx.enabled;
      e.currentTarget.textContent = sfx.enabled ? '音效 开' : '音效 关';
    });
    root.querySelector('[data-lb-vol]')?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      sfx.setVolume(pct / 100);
      if (volVal) volVal.textContent = `${pct}%`;
    });

    // Reset board immediately (renders fallback tiles on frame 0), then redraw live as each sprite decodes
    resetGame();
    const unsubSprites = ensureSprites(() => {
      if (!root.isConnected) return;
      renderBoard();
      renderTray();
    });

    activeCleanup = () => {
      unsubSprites();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      if (state.dragging?.ghostEl) state.dragging.ghostEl.remove();
      cancelAnimationFrame(state.burstRaf);
      sfx.stopBgm(bgmStatus, bgmCard);
    };
  }

  function bootstrap() {
    initGamesHub();
    const root = document.querySelector('[data-lahai-root]');
    if (!root) {
      if (activeCleanup) { activeCleanup(); activeCleanup = null; }
      return;
    }
    if (root.dataset.mounted !== '1') {
      if (activeCleanup) { activeCleanup(); activeCleanup = null; }
      mountLahai(root);
    }
  }

  document.addEventListener('lily:before-page-swap', () => {
    if (activeCleanup) { activeCleanup(); activeCleanup = null; }
  });
  document.addEventListener('lily:game-switched', (e) => {
    if (e.detail?.id !== 'lahai-blocks') sfx.stopBgm();
  });
  document.addEventListener('lily:page-ready', bootstrap);

  // Instant PJAX detection: mount the exact microtask #app swaps to /games/ (zero waiting for requestIdleCallback)
  const appEl = document.getElementById('app');
  if (appEl && 'MutationObserver' in window) {
    new MutationObserver(() => {
      const root = appEl.querySelector('[data-lahai-root]:not([data-mounted="1"])');
      if (root) bootstrap();
      else if (appEl.querySelector('[data-games-hub]:not([data-bound="1"])')) initGamesHub();
    }).observe(appEl, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
