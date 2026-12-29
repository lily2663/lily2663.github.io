// Wuthering Waves (鸣潮) — Deterministic Resonance Frequency Waveform Signature
// Generates a unique, crisp vector acoustic frequency spectrum per article title.

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seedRandom(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// Curated Wuthering Waves acoustic resonance palettes [primary, crest/highlight, wave]
const palettes = [
  ['#45c7b5', '#e8cf94', '#7ce8da'], // Aero / Jade Resonance
  ['#5bc0eb', '#f0d799', '#9be2ff'], // Glacio / Clear Frequency
  ['#4fd1c5', '#c8b6ff', '#8ef2e7'], // Resonance Cyan-Violet
  ['#68d391', '#e8cf94', '#9ae6b4'], // Verdant Pulse
  ['#7aa2f7', '#7dcfff', '#b4f9f8'], // Nocturne Wave
];

export function makePixelSprite(title) {
  const random = seedRandom(hashString(title || 'lily'));
  const [cMain, cPeak, cWave] = palettes[Math.floor(random() * palettes.length)];

  const W = 88;
  const H = 32;
  const midY = H / 2;
  const barCount = 17;
  const step = 4.6;
  const startX = (W - (barCount - 1) * step) / 2;

  // Dual-harmonic acoustic envelope (gives authentic Wuthering Waves tacet resonance silhouette)
  const peakA = 0.28 + random() * 0.22;
  const peakB = 0.56 + random() * 0.22;
  const phase = random() * Math.PI * 2;
  const freq = 1.6 + random() * 1.4;

  let bars = '';
  let peakIndex = 0;
  let peakAmp = 0;
  const points = [];

  for (let i = 0; i < barCount; i++) {
    const t = i / (barCount - 1); // 0..1
    const edgeWindow = Math.sin(Math.PI * t); // tapers gracefully at edges
    const envA = Math.exp(-Math.pow((t - peakA) / 0.16, 2));
    const envB = 0.78 * Math.exp(-Math.pow((t - peakB) / 0.14, 2));
    const harmonic = 0.65 + 0.35 * Math.abs(Math.sin(t * Math.PI * freq + phase));
    const jitter = 0.78 + random() * 0.42;

    const amp = Math.max(1.8, Math.min(12.5, (envA + envB) * edgeWindow * harmonic * jitter * 12.2));
    if (amp > peakAmp) {
      peakAmp = amp;
      peakIndex = i;
    }

    const x = +(startX + i * step).toFixed(1);
    const y = +(midY - amp).toFixed(1);
    const h = +(amp * 2).toFixed(1);
    const isCrest = amp > 8.2;
    const fill = isCrest ? cPeak : cMain;
    const op = isCrest ? '0.92' : (0.45 + (amp / 12.5) * 0.42).toFixed(2);

    bars += `<rect x="${(x - 0.9).toFixed(1)}" y="${y}" width="1.8" height="${h}" rx="0.9" fill="${fill}" fill-opacity="${op}"/>`;

    // Alternating signed wave point for smooth resonance curve
    const sign = (i % 2 === 0 ? -1 : 1) * (0.55 + 0.35 * Math.sin(i * 0.9 + phase));
    points.push([x, +(midY + sign * amp * 0.72).toFixed(1)]);
  }

  // Build smooth quadratic Bezier wave curve across the spectrum
  let waveD = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const xc = +((points[i][0] + points[i + 1][0]) / 2).toFixed(1);
    const yc = +((points[i][1] + points[i + 1][1]) / 2).toFixed(1);
    waveD += ` Q ${points[i][0]} ${points[i][1]} ${xc} ${yc}`;
  }
  const last = points[points.length - 1];
  waveD += ` L ${last[0]} ${last[1]}`;

  // Tacet-inspired tiny diamond resonance node at primary crest
  const px = +(startX + peakIndex * step).toFixed(1);
  const py = +(midY - Math.min(13.2, peakAmp + 1.5)).toFixed(1);
  const diamond = `<polygon points="${px},${(py - 2).toFixed(1)} ${(px + 2).toFixed(1)},${py} ${px},${(py + 2).toFixed(1)} ${(px - 2).toFixed(1)},${py}" fill="${cPeak}" fill-opacity="0.95"/>`;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" fill="none">` +
    `<line x1="2" y1="${midY}" x2="${W - 2}" y2="${midY}" stroke="${cMain}" stroke-opacity="0.24" stroke-width="0.8"/>` +
    bars +
    `<path d="${waveD}" stroke="${cWave}" stroke-opacity="0.68" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>` +
    diamond +
    `</svg>`;

  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function attachPixelSprite(card) {
  if (card.querySelector('.pixel-sprite')) return;
  const source = makePixelSprite(card.querySelector('.item-title')?.textContent || '');
  if (!source) return;
  const sprite = document.createElement('div');
  sprite.className = 'pixel-sprite';
  sprite.setAttribute('aria-hidden', 'true');
  sprite.style.backgroundImage = `url("${source}")`;
  card.append(sprite);
}
