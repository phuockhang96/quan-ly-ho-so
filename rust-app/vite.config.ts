import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // The parent Electron app has a PostCSS config; keep this standalone UI
  // independent so clean CI installs do not need its Tailwind dependency.
  css: {
    postcss: { plugins: [] }
  },
  server: {
    port: 1420,
    strictPort: true
  }
})
