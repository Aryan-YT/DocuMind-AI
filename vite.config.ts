
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',

      includeAssets: ['favicon.svg'],

      manifest: {
        name: 'DocuMind AI',
        short_name: 'DocuMind',
        description: 'Your offline-first personal document library',
        theme_color: '#111827',
        background_color: '#f5f7fb',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      },

      workbox: {
        // Precache the local OCR worker, WASM cores and bundled language pack.
        // This makes a fresh PWA install capable of scanning while fully offline.
        globPatterns: [
          '**/*.{js,css,html,svg,woff2}',
          '**/tesseract/**/*'
        ],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,

        navigateFallback: '/index.html',

        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.pathname.includes('/tesseract/'),

            handler: 'CacheFirst',

            options: {
              cacheName: 'documind-tesseract-assets',

              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ]
})
