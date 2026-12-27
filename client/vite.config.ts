import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'offline.html',
        'styles/jammu-offline-style.json',
        'maps/jk-base-overview.pmtiles',
      ],
      manifest: {
        name: 'ZeroBar J&K — Offline Jammu Navigation & Survival',
        short_name: 'ZeroBar J&K',
        description:
          'Offline-first Jammu & Kashmir navigation, PMTiles maps, A* routing, nearby hospitals, transit fares, and SOS QR.',
        theme_color: '#142A43',
        background_color: '#F7F8FA',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,json,pbf}'],
        // Large .pmtiles and routing binary graphs are managed separately in OPFS/IndexedDB;
        // only the lightweight bundled jk-base-overview.pmtiles (1.37 MB) is precached.
        globIgnores: ['**/*.pmtiles', '!**/jk-base-overview.pmtiles', '**/*.bin.gz', '**/jammu-routing-graph.json'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            urlPattern: /^\/api\/.*/i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  worker: {
    format: 'es',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
