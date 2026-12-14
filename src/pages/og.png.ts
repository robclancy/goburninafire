import type { APIRoute } from 'astro';
import { generateBurnOgJpeg } from '../lib/og';

export const GET: APIRoute = async ({ url }) => {
  const query = url.searchParams.get('q') || '';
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
