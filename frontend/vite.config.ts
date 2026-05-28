import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['logo.png'],
      manifest: {
        name: 'T-WAKAS HARDWARE POS',
        short_name: 'T-WAKAS POS',
        description: 'Point of sale for T-Wakas Hardware branches',
        theme_color: '#c07b3e',
        background_color: '#f5f3ef',
        display: 'standalone',
        orientation: 'portrait-primary',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/logo.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/logo.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api/],
        runtimeCaching: [
          // Cache GET /api/products — NetworkFirst with 24 h cache (offline fallback)
          {
            urlPattern: /\/api\/products(\?.*)?$/,
            handler: 'NetworkFirst' as const,
            options: {
              cacheName: 'api-products',
              expiration: { maxEntries: 10, maxAgeSeconds: 86400 },
              networkTimeoutSeconds: 5,
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Cache GET /api/inventory — NetworkFirst with 24 h cache
          {
            urlPattern: /\/api\/inventory(\?.*)?$/,
            handler: 'NetworkFirst' as const,
            options: {
              cacheName: 'api-inventory',
              expiration: { maxEntries: 10, maxAgeSeconds: 86400 },
              networkTimeoutSeconds: 5,
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Cache GET /api/receipt-settings — StaleWhileRevalidate
          {
            urlPattern: /\/api\/receipt-settings/,
            handler: 'StaleWhileRevalidate' as const,
            options: {
              cacheName: 'api-receipt-settings',
              expiration: { maxEntries: 10, maxAgeSeconds: 86400 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
