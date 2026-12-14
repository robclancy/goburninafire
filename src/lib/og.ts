import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import opentype from 'opentype.js';

const WIDTH = 1200;
const HEIGHT = 630;
const CARD_CANVAS_W = 380;
const CARD_CANVAS_H = 420;

interface OgAssets {
  bg: Buffer;
  fire: Buffer;
  cardMask: Buffer;
  cardRim: Buffer;
  textMask: Buffer;
  textRim: Buffer;
  font: opentype.Font;
}

let assetsPromise: Promise<OgAssets> | null = null;

async function readAsset(relPath: string): Promise<Buffer> {
  const candidates = [
    resolve(process.cwd(), relPath),
    resolve(process.cwd(), 'dist', relPath),
    new URL(`../../${relPath}`, import.meta.url),
  ];
  for (const candidate of candidates) {
    try {
      return await readFile(candidate);
    } catch {
      // try next path
    }
  }
  throw new Error(`Missing OG asset: ${relPath}`);
}

function getAssets(): Promise<OgAssets> {
  if (!assetsPromise) {
    assetsPromise = Promise.all([
      readAsset('src/assets/og/bg.jpg'),
      readAsset('src/assets/og-fire.jpg'),
      readAsset('src/assets/og/card-mask.png'),
      readAsset('src/assets/og/card-rim.png'),
      readAsset('src/assets/og/text-mask.png'),
      readAsset('src/assets/og/text-rim.png'),
      readAsset('src/assets/fonts/MetalMania-Regular.ttf'),
    ]).then(([bg, fire, cardMask, cardRim, textMask, textRim, fontBuf]) => {
      const arrayBuf = fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength);
      return {
        bg,
        fire,
        cardMask,
        cardRim,
        textMask,
        textRim,
        font: opentype.parse(arrayBuf),
      };
    });
  }
  return assetsPromise;
}

function wrapLines(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1 || text.length <= 12) return [text];

  let bestSplit = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  return [words.slice(0, bestSplit).join(' '), words.slice(bestSplit).join(' ')];
}

function buildTextPaths(font: opentype.Font, text: string): string {
  const lines = wrapLines(text);
  const maxWidth = 1000;
  let fontSize = lines.length === 1 ? 188 : 124;

  for (const line of lines) {
    const measured = font.getAdvanceWidth(line, fontSize);
    if (measured > maxWidth) {
      fontSize = Math.floor(fontSize * (maxWidth / measured));
    }
  }
  fontSize = Math.max(52, fontSize);

  const lineHeight = fontSize * 1.04;
  // Aligns bottom of text with the pre-baked fractal burn edge at y=436
  const baseY = lines.length === 1 ? 470 : 356;

  return lines
    .map((line, idx) => {
      const width = font.getAdvanceWidth(line, fontSize);
      const x = (WIDTH - width) / 2;
      const y = baseY + idx * lineHeight;
      return font.getPath(line, x, y, fontSize).toPathData(2);
    })
    .join(' ');
}

async function fetchTwitterAvatar(username: string): Promise<Buffer | null> {
  const controller = new AbortController();
  // Keep timeout tight so Twitterbot never times out waiting for the embed
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`https://unavatar.io/twitter/${encodeURIComponent(username)}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'goburninafire-og/1.0',
        Accept: 'image/*',
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 100) return null;
    return Buffer.from(arr);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function renderBurningText(assets: OgAssets, text: string): Promise<Buffer> {
  const paths = buildTextPaths(assets.font, text);

  // Filter-free vector SVG (renders in ~15ms instead of 1200ms)
  const textSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
      <defs>
        <linearGradient id="mf" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fff4b0"/>
          <stop offset="40%" stop-color="#ffd24d"/>
          <stop offset="78%" stop-color="#ff7a0a"/>
          <stop offset="100%" stop-color="#a81d00"/>
        </linearGradient>
      </defs>
      <path d="${paths}" fill="url(#mf)"/>
    </svg>`
  );

  // Apply pre-baked fractal glowing coal rim ONLY inside text glyphs, then mask away burned bottom
  const burnedLetters = await sharp(textSvg)
    .composite([
      { input: assets.textRim, blend: 'atop' },
      { input: assets.textMask, blend: 'dest-in' },
    ])
    .png({ compressionLevel: 1 })
    .toBuffer();

  // Fast native libvips orange glow behind letters
  const glowSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
      <path d="${paths}" fill="#ff5500" opacity="0.65"/>
    </svg>`
  );
  const glowLayer = await sharp(glowSvg)
    .blur(12)
    .composite([{ input: assets.textMask, blend: 'dest-in' }])
    .png({ compressionLevel: 1 })
    .toBuffer();

  return sharp(assets.bg)
    .composite([
      { input: glowLayer, blend: 'over' },
      { input: burnedLetters, blend: 'over' },
      { input: assets.fire, blend: 'screen' },
    ])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}

async function renderBurningAvatar(assets: OgAssets, avatarBuf: Buffer): Promise<Buffer> {
  const avatarResized = await sharp(avatarBuf)
    .resize(290, 290, { fit: 'cover', position: 'centre' })
    .modulate({ brightness: 0.96, saturation: 1.08 })
    .png({ compressionLevel: 1 })
    .toBuffer();

  const cx = 29;
  const cy = 19;
  const cw = 322;
  const ch = 382;

  // Torn paper card backing (filter-free SVG)
  const paperSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_CANVAS_W}" height="${CARD_CANVAS_H}">
      <defs>
        <linearGradient id="p" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#efe8db"/>
          <stop offset="65%" stop-color="#dfd1b9"/>
          <stop offset="90%" stop-color="#844b20"/>
          <stop offset="100%" stop-color="#220b03"/>
        </linearGradient>
      </defs>
      <path d="M${cx + 6},${cy + 7} C${cx + 40},${cy} ${cx + 90},${cy + 9} ${cx + 140},${cy + 3} C${cx + 200},${cy + 7} ${cx + 260},${cy} ${cx + cw - 6},${cy + 10} C${cx + cw},${cy + 90} ${cx + cw - 5},${cy + 190} ${cx + cw - 2},${cy + ch - 18} L${cx + 4},${cy + ch - 18} C${cx},${cy + 210} ${cx + 7},${cy + 105} ${cx + 6},${cy + 7} Z" fill="url(#p)"/>
    </svg>`
  );

  // Subtle warm orange under-lighting cast across the portrait
  const firelightSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="290" height="290">
      <defs>
        <radialGradient id="fl" cx="50%" cy="98%" r="78%">
          <stop offset="0%" stop-color="#ff9b1e" stop-opacity="0.62"/>
          <stop offset="52%" stop-color="#ff4100" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="#ff4100" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="290" height="290" fill="url(#fl)"/>
    </svg>`
  );

  const burnedCard = await sharp(paperSvg)
    .composite([
      { input: avatarResized, left: cx + 18, top: cy + 16, blend: 'over' },
      { input: firelightSvg, left: cx + 18, top: cy + 16, blend: 'over' },
      { input: assets.cardRim, blend: 'atop' },
      { input: assets.cardMask, blend: 'dest-in' },
    ])
    .rotate(-2.2, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 1 })
    .toBuffer();

  const cardMeta = await sharp(burnedCard).metadata();
  const cardLeft = Math.round((WIDTH - (cardMeta.width || CARD_CANVAS_W)) / 2);
  const cardTop = 142;

  return sharp(assets.bg)
    .composite([
      { input: burnedCard, left: cardLeft, top: cardTop, blend: 'over' },
      { input: assets.fire, blend: 'screen' },
    ])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}

export async function generateBurnOgJpeg(query: string): Promise<Buffer> {
  const raw = query.trim().slice(0, 60);
  const displayText = raw || 'GO BURN IN A FIRE';
  const isHandle = raw.startsWith('@') && raw.length > 1;
  const username = isHandle
    ? raw.slice(1).replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()
    : null;

  const assets = await getAssets();

  if (username) {
    const avatarBuf = await fetchTwitterAvatar(username);
    if (avatarBuf) {
      try {
        return await renderBurningAvatar(assets, avatarBuf);
      } catch {
        // Fall through to burning text if avatar decoding fails
      }
    }
    return renderBurningText(assets, `@${username.toUpperCase()}`);
  }

  return renderBurningText(assets, displayText.toUpperCase());
}
