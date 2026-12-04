// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// https://astro.build/config
// Static output with a Node adapter so the Phase 2 stub API route can opt out of prerendering.
export default defineConfig({
  adapter: node({ mode: 'standalone' }),
});
