import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

const SITE_URL = process.env.SITE_URL || 'https://example.com';

export default defineConfig({
  site: SITE_URL,
  output: 'server',
  build: {
    inlineStylesheets: 'always',
  },
  devToolbar: {
    enabled: false,
  },
  security: {
    checkOrigin: false,
  },
  vite: {
    build: {
      sourcemap: false,
      cssCodeSplit: true,
    },
    css: {
      devSourcemap: false,
    },
  },
  adapter: node({
    mode: 'standalone',
  }),
});
