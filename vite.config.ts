import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const base = process.env.VITE_BASE ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: base,
        name: 'Browser Soccer Manager',
        short_name: 'Soccer Mgr',
        description: 'Manage a soccer club season after season. Works offline.',
        display: 'standalone',
        start_url: base,
        scope: base,
        background_color: '#0b1120',
        theme_color: '#0b1120',
        categories: ['games', 'sports'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      // The game has no server: everything it needs, the worker included, is precached.
      workbox: { globPatterns: ['**/*.{html,js,css,svg,png}'] },
    }),
  ],
  worker: { format: 'es' },
});
