import type { APIRoute } from 'astro';
import { generateBurnOgJpeg } from '../../lib/og';

export const GET: APIRoute = async ({ params }) => {
  const rawParam = params.slug || 'home';
  let decoded = rawParam;
  try {
    decoded = decodeURIComponent(rawParam);
  } catch {
    decoded = rawParam;
  }

  let query = '';
  if (decoded === 'home') {
    query = '';
  } else if (decoded.startsWith('x-')) {
    query = `@${decoded.slice(2)}`;
  } else if (decoded.startsWith('t-')) {
    query = decoded.slice(2);
  } else {
    query = decoded;
  }

  const jpeg = await generateBurnOgJpeg(query);

  return new Response(new Uint8Array(jpeg), {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(jpeg.byteLength),
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
      'Vercel-CDN-Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
};
