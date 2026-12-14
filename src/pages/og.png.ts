import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import opentype from 'opentype.js';

const WIDTH = 1200;
const HEIGHT = 630;

// Module-level caches for fast warm serverless invocations
let fireBufferPromise: Promise<Buffer> | null = null;
let fontPromise: Promise<opentype.Font> | null = null;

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

function getFireBuffer(): Promise<Buffer> {
  if (!fireBufferPromise) {
    fireBufferPromise = readAsset('src/assets/og-fire.jpg');
  }
  return fireBufferPromise;
}

function getMetalFont(): Promise<opentype.Font> {
  if (!fontPromise) {
    fontPromise = readAsset('src/assets/fonts/MetalMania-Regular.ttf').then((buf) => {
      const arrayBuf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      return opentype.parse(arrayBuf);
    });
  }
  return fontPromise;
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function generateDebrisSvg(seed: number): string {
  const rand = seeded(seed || 42);
  const glowHalos: string[] = [];
  const sparkCores: string[] = [];
  const ashParts: string[] = [];

  // Glowing sparks rising into the black sky
  for (let i = 0; i < 46; i++) {
    const cx = 140 + rand() * 920;
    const cy = 24 + rand() * 380;
    const r = 1.0 + rand() * 1.9;
    const op = (0.4 + rand() * 0.6).toFixed(2);
    const hot = rand() < 0.55;
    const fill = hot ? '#fff0a8' : '#ff8c24';
    const rot = Math.round((rand() - 0.5) * 28);
    glowHalos.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r * 3.2).toFixed(1)}" fill="#ff5500" opacity="${(+op * 0.55).toFixed(2)}"/>`
    );
    sparkCores.push(
      `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${r.toFixed(1)}" ry="${(r * 2.1).toFixed(1)}" fill="${fill}" opacity="${op}" transform="rotate(${rot} ${cx.toFixed(1)} ${cy.toFixed(1)})"/>`
    );
  }

  // Sharp irregular burnt ash flakes
  const ashShapes = [
    '0,2 6,0 13,2 10,6 5,7 1,5',
    '2,0 10,1 14,4 9,7 3,8 0,4',
    '0,3 5,0 12,1 11,5 6,7 1,6',
  ];
  for (let i = 0; i < 26; i++) {
    const x = 180 + rand() * 840;
    const y = 38 + rand() * 355;
    const scale = (0.65 + rand() * 1.15).toFixed(2);
    const rot = Math.round(rand() * 360);
    const hot = rand() < 0.45;
    const op = (0.4 + rand() * 0.5).toFixed(2);
    const fill = hot ? '#e6550a' : '#3a302b';
    ashParts.push(
      `<polygon points="${ashShapes[i % 3]}" fill="${fill}" opacity="${op}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot}) scale(${scale})"/>`
    );
  }

  return (
    `<g filter="url(#sparkBlur)">${glowHalos.join('')}</g>` +
    `<g>${ashParts.join('')}${sparkCores.join('')}</g>`
  );
}

function wrapLines(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1 || text.length <= 12) return [text];

  // Balance into 2 lines cleanly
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

function buildTextPaths(font: opentype.Font, text: string): { paths: string; bottomY: number } {
  const lines = wrapLines(text);
  const maxWidth = 1000;
  let fontSize = lines.length === 1 ? 186 : 124;

  // Shrink until widest line fits inside maxWidth
  for (const line of lines) {
    const measured = font.getAdvanceWidth(line, fontSize);
    if (measured > maxWidth) {
      fontSize = Math.floor(fontSize * (maxWidth / measured));
    }
  }
  fontSize = Math.max(52, fontSize);

  const lineHeight = fontSize * 1.04;
  // Position text right inside the licking flame crest
  const baseY = lines.length === 1 ? 470 : 358;
  const pathStrings: string[] = [];

  lines.forEach((line, idx) => {
    const width = font.getAdvanceWidth(line, fontSize);
    const x = (WIDTH - width) / 2;
    const y = baseY + idx * lineHeight;
    const p = font.getPath(line, x, y, fontSize);
    pathStrings.push(p.toPathData(2));
  });

  return {
    paths: pathStrings.join(' '),
    bottomY: baseY + (lines.length - 1) * lineHeight,
  };
}

function buildTextSubjectSvg(font: opentype.Font, text: string, seed: number): Buffer {
  const { paths, bottomY } = buildTextPaths(font, text);
  // Place fractal burn edge chewing into the lower ~25% of the text
  const burnY = Math.round(bottomY - 34);
  const debris = generateDebrisSvg(seed);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <radialGradient id="furnace" cx="50%" cy="94%" r="72%">
      <stop offset="0%" stop-color="#ff6a0a" stop-opacity="0.58"/>
      <stop offset="45%" stop-color="#a81d00" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#040303" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="aura" cx="50%" cy="66%" r="44%">
      <stop offset="0%" stop-color="#ff8c1a" stop-opacity="0.48"/>
      <stop offset="55%" stop-color="#ff3800" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#040303" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="metalFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff4b0"/>
      <stop offset="38%" stop-color="#ffd24d"/>
      <stop offset="76%" stop-color="#ff7a0a"/>
      <stop offset="100%" stop-color="#a81d00"/>
    </linearGradient>
    <filter id="glow" x="-15%" y="-25%" width="130%" height="160%">
      <feGaussianBlur stdDeviation="16" result="b"/>
      <feMerge>
        <feMergeNode in="b"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
    <filter id="burnNoise" filterUnits="userSpaceOnUse" x="0" y="${burnY - 90}" width="${WIDTH}" height="240">
      <feTurbulence type="fractalNoise" baseFrequency="0.018 0.045" numOctaves="4" seed="11" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="52" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="softGlow"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="sparkBlur"><feGaussianBlur stdDeviation="4"/></filter>
    <mask id="burnMask">
      <rect x="0" y="0" width="${WIDTH}" height="${burnY - 25}" fill="#fff"/>
      <rect x="0" y="${burnY - 45}" width="${WIDTH}" height="52" fill="#fff" filter="url(#burnNoise)"/>
    </mask>
    <clipPath id="glyphClip">
      <path d="${paths}"/>
    </clipPath>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="#040303"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#furnace)"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#aura)"/>

  ${debris}

  <g mask="url(#burnMask)">
    <!-- Fiery glow behind letters -->
    <path d="${paths}" fill="#ff5500" opacity="0.7" filter="url(#glow)"/>
    <!-- Main molten Metal Mania glyphs -->
    <path d="${paths}" fill="url(#metalFill)"/>
    <!-- Fractal soot + blazing coal rim clipped inside the glyphs -->
    <g clip-path="url(#glyphClip)" filter="url(#burnNoise)">
      <rect x="0" y="${burnY - 26}" width="${WIDTH}" height="32" fill="#180300" fill-opacity="0.88" filter="url(#softGlow)"/>
      <rect x="0" y="${burnY - 8}" width="${WIDTH}" height="18" fill="#ff3c00" filter="url(#softGlow)"/>
      <rect x="0" y="${burnY - 2}" width="${WIDTH}" height="7" fill="#fff3b0"/>
    </g>
  </g>
</svg>`;

  return Buffer.from(svg);
}

async function fetchTwitterAvatar(username: string): Promise<Buffer | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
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

async function buildAvatarSubjectSvg(avatarBuf: Buffer, username: string, seed: number): Promise<Buffer> {
  // Normalize avatar into a crisp 290x290 PNG data URI, slightly warmed for firelight
  const normalizedAvatar = await sharp(avatarBuf)
    .resize(290, 290, { fit: 'cover', position: 'centre' })
    .modulate({ brightness: 0.96, saturation: 1.08 })
    .png()
    .toBuffer();
  const avatarDataUri = `data:image/png;base64,${normalizedAvatar.toString('base64')}`;

  const cardW = 322;
  const cardH = 382;
  const cardX = Math.round((WIDTH - cardW) / 2);
  const cardY = 166;
  // Fractal burn line chewing right across the bottom ~26% of the photo print, deep in the licking flames
  const burnY = cardY + 278;
  const debris = generateDebrisSvg(seed);
  const safeHandle = `@${username}`.replace(/[<>&"']/g, '');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <radialGradient id="furnace" cx="50%" cy="94%" r="72%">
      <stop offset="0%" stop-color="#ff6a0a" stop-opacity="0.6"/>
      <stop offset="45%" stop-color="#a81d00" stop-opacity="0.25"/>
      <stop offset="100%" stop-color="#040303" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="cardAura" cx="50%" cy="56%" r="36%">
      <stop offset="0%" stop-color="#ff8c1a" stop-opacity="0.62"/>
      <stop offset="52%" stop-color="#ff3800" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#040303" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="paperBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#efe8db"/>
      <stop offset="65%" stop-color="#dfd1b9"/>
      <stop offset="90%" stop-color="#844b20"/>
      <stop offset="100%" stop-color="#220b03"/>
    </linearGradient>
    <radialGradient id="faceFirelight" cx="50%" cy="98%" r="78%">
      <stop offset="0%" stop-color="#ff9b1e" stop-opacity="0.65"/>
      <stop offset="52%" stop-color="#ff4100" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="#ff4100" stop-opacity="0"/>
    </radialGradient>
    <filter id="burnNoise" filterUnits="userSpaceOnUse" x="${cardX - 60}" y="${burnY - 90}" width="${cardW + 120}" height="220">
      <feTurbulence type="fractalNoise" baseFrequency="0.028 0.052" numOctaves="4" seed="11" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="68" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="softGlow"><feGaussianBlur stdDeviation="8"/></filter>
    <filter id="tightGlow"><feGaussianBlur stdDeviation="2.5"/></filter>
    <filter id="sparkBlur"><feGaussianBlur stdDeviation="4"/></filter>
    <clipPath id="tornCard">
      <path d="M${cardX + 6},${cardY + 7} C${cardX + 40},${cardY} ${cardX + 90},${cardY + 9} ${cardX + 140},${cardY + 3} C${cardX + 200},${cardY + 7} ${cardX + 260},${cardY} ${cardX + cardW - 6},${cardY + 10} C${cardX + cardW},${cardY + 90} ${cardX + cardW - 5},${cardY + 190} ${cardX + cardW - 2},${cardY + cardH - 18} L${cardX + 4},${cardY + cardH - 18} C${cardX},${cardY + 210} ${cardX + 7},${cardY + 105} ${cardX + 6},${cardY + 7} Z"/>
    </clipPath>
    <mask id="burnMask">
      <rect x="0" y="0" width="${WIDTH}" height="${burnY - 22}" fill="#fff"/>
      <rect x="${cardX - 40}" y="${burnY - 50}" width="${cardW + 80}" height="58" fill="#fff" filter="url(#burnNoise)"/>
    </mask>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="#040303"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#furnace)"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#cardAura)"/>

  ${debris}

  <g transform="rotate(-2.2 ${WIDTH / 2} ${cardY + cardH / 2})" mask="url(#burnMask)">
    <g clip-path="url(#tornCard)">
      <!-- Matte torn photo print -->
      <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" fill="url(#paperBg)"/>
      <!-- User's X avatar -->
      <image href="${avatarDataUri}" x="${cardX + 16}" y="${cardY + 16}" width="290" height="290" preserveAspectRatio="xMidYMid slice"/>
      <!-- Warm orange firelight cast onto the face -->
      <rect x="${cardX + 16}" y="${cardY + 16}" width="290" height="290" fill="url(#faceFirelight)"/>
      <!-- Handle caption -->
      <text x="${WIDTH / 2}" y="${cardY + 338}" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="700" fill="#211108">${safeHandle}</text>

      <!-- Fractal darkened soot + incandescent glowing coal rim hugging the burn line -->
      <g filter="url(#burnNoise)">
        <rect x="${cardX - 30}" y="${burnY - 38}" width="${cardW + 60}" height="46" fill="#120300" fill-opacity="0.92" filter="url(#softGlow)"/>
        <rect x="${cardX - 30}" y="${burnY - 14}" width="${cardW + 60}" height="24" fill="#ff3c00" fill-opacity="0.98" filter="url(#softGlow)"/>
        <rect x="${cardX - 30}" y="${burnY - 4}" width="${cardW + 60}" height="12" fill="#ff9e1b" filter="url(#tightGlow)"/>
        <rect x="${cardX - 30}" y="${burnY + 2}" width="${cardW + 60}" height="6" fill="#fff4bd" filter="url(#tightGlow)"/>
      </g>
    </g>
  </g>
</svg>`;

  return Buffer.from(svg);
}

export const GET: APIRoute = async ({ url }) => {
  const raw = (url.searchParams.get('q') || '').trim().slice(0, 60);
  const displayText = raw || 'GO BURN IN A FIRE';
  const isHandle = raw.startsWith('@') && raw.length > 1;
  const username = isHandle
    ? raw.slice(1).replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()
    : null;

  const seed = hashString(displayText.toLowerCase());

  const [fireBuf, font] = await Promise.all([getFireBuffer(), getMetalFont()]);

  let subjectSvg: Buffer;
  if (username) {
    const avatarBuf = await fetchTwitterAvatar(username);
    if (avatarBuf) {
      subjectSvg = await buildAvatarSubjectSvg(avatarBuf, username, seed);
    } else {
      subjectSvg = buildTextSubjectSvg(font, `@${username.toUpperCase()}`, seed);
    }
  } else {
    subjectSvg = buildTextSubjectSvg(font, displayText.toUpperCase(), seed);
  }

  // Composite real fire frame cleanly over the burning subject via 'screen' blend
  const output = await sharp(subjectSvg)
    .resize(WIDTH, HEIGHT)
    .composite([
      {
        input: fireBuf,
        blend: 'screen',
      },
    ])
    .png({ compressionLevel: 8 })
    .toBuffer();

  return new Response(new Uint8Array(output), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
};
