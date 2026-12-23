import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [react()],
  // no inlined files: the page's rules allow only what it is served
  build: { assetsInlineLimit: 0, rollupOptions: { input: ['index.html', 'home.html'] } },
  server: {
    port: 4201,
    strictPort: true,
    // run the server beside it: SITE_URL=http://localhost:4201 bun run server
    proxy: Object.fromEntries(['/api', '/h/', '/v1', '/.well-known'].map((path) => [path, 'http://127.0.0.1:4200'])),
  },
});
