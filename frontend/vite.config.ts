import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

import { cloudflare } from "@cloudflare/vite-plugin";

const isCapacitorBuild = process.env.VITE_CAPACITOR === 'true';

export default defineConfig({
  base: isCapacitorBuild ? './' : '/',
  plugins: [
    react(),
    ...(!isCapacitorBuild
      ? [
          VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['favicon.ico', 'vite.svg', 'icons/*.png', 'icons/*.svg'],
            manifest: {
              name: 'AgroControl Móvil',
              short_name: 'AgroControl',
              description: 'Aplicación Móvil Offline-First para Vendedores en Ruta - AgroControl Pro',
              theme_color: '#059669',
              background_color: '#020617',
              display: 'standalone',
              orientation: 'portrait',
              start_url: '/movil',
              scope: '/',
              icons: [
                {
                  src: '/icons/icon-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
                {
                  src: '/icons/icon-512x512.png',
                  sizes: '512x512',
                  type: 'image/png',
                },
                {
                  src: '/icons/icon-512x512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'any maskable',
                },
              ],
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
              runtimeCaching: [
                {
                  urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
                  handler: 'NetworkOnly',
                },
              ],
              navigateFallback: '/index.html',
              navigateFallbackAllowlist: [/^\/movil/, /^\/$/],
            },
          }),
          cloudflare(),
        ]
      : []),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:8787',
        changeOrigin: true,
        secure: true,
      },
    },
  },
});
