// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

// https://astro.build/config
export default defineConfig({
  output: 'server',
  adapter: vercel({
    includeFiles: [
      './src/assets/og-fire.jpg',
      './src/assets/og/bg.jpg',
      './src/assets/og/card-mask.png',
      './src/assets/og/card-rim.png',
      './src/assets/og/text-mask.png',
      './src/assets/og/text-rim.png',
      './src/assets/fonts/MetalMania-Regular.ttf',
    ],
  }),
});
