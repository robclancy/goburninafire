// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

// https://astro.build/config
export default defineConfig({
  output: 'server',
  adapter: vercel({
    includeFiles: [
      './src/assets/og-fire.jpg',
      './src/assets/fonts/MetalMania-Regular.ttf',
    ],
  }),
});
