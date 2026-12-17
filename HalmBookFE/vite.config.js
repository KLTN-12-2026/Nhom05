import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import mkcert from 'vite-plugin-mkcert'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [
    react(),
    mkcert(),
    {
      name: 'pdfjs-local-resources',
      apply: 'build',
      generateBundle() {
        // PDF.js requests these by their original filenames at read time.
        const root = new URL('./node_modules/pdfjs-dist/', import.meta.url)
        for (const dir of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
          for (const entry of readdirSync(new URL(dir, root), { withFileTypes: true })) {
            if (!entry.isFile()) continue
            const name = dir + '/' + entry.name
            this.emitFile({ type: 'asset', fileName: 'libs/pdfjs/' + name, source: readFileSync(new URL(name, root)) })
          }
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    host: 'localhost', 
    port: 5173,
    https: true,       // Lệnh bắt buộc để Vite chuyển sang giao thức HTTPS
    headers: {         
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Cross-Origin-Embedder-Policy': 'unsafe-none',
    }
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules')) {
            if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) {
              return 'vendor-react';
            }
            if (id.includes('axios')) {
              return 'vendor-axios';
            }
            if (id.includes('@react-oauth/google') || id.includes('react-facebook-login')) {
              return 'vendor-oauth';
            }
            if (id.includes('react-markdown') || id.includes('remark') || id.includes('unified') || id.includes('mdast') || id.includes('micromark')) {
              return 'vendor-markdown';
            }
            if (id.includes('react-toastify') || id.includes('bootstrap')) {
              return 'vendor-ui';
            }
          }
        }
      }
    }
  }
})
