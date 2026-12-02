import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// During development the PHP API runs on http://127.0.0.1:8080 (php -S) or under XAMPP.
// Change the target below to match your backend URL.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.IAR_API || 'http://127.0.0.1:8080', changeOrigin: true } },
  },
  build: { outDir: 'dist' },
})
