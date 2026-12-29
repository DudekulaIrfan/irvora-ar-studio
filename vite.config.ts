import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig } from 'vite'

/**
 * Dev server binds to 0.0.0.0 so the app can be opened from a phone on the same
 * network (needed to test real WebXR AR). WebXR requires a secure context:
 * use the HTTPS dev script (`npm run dev:https`) or deploy behind TLS.
 */
export default defineConfig({
  // `npm run dev:https` serves over a self-signed certificate so phones on the
  // same network can open a secure context (required for WebXR + camera).
  plugins: [react(), ...(process.env.HTTPS_DEV ? [basicSsl()] : [])],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // The Arena preview proxies the app from another origin.
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three')) return 'three'
          if (id.includes('@google/model-viewer')) return 'modelviewer'
          return undefined
        },
      },
    },
  },
})
