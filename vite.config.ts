import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tsconfigPaths from "vite-tsconfig-paths";

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // Web deep links need root assets; file:// desktop builds need relative assets.
  base: mode === 'desktop' ? './' : '/',
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { proxy: { '/api/rail': { target: 'https://www.yukino.bond', changeOrigin: true }, '/api/f1': { target: 'http://127.0.0.1:8788', changeOrigin: true }, '/api/ip': { target: 'http://127.0.0.1:8788', changeOrigin: true } } },
  build: {
    sourcemap: 'hidden',
    rollupOptions: {
      input:
        mode === 'desktop'
          ? { web: 'index.html', desktop: 'desktop.html' }
          : { web: 'index.html' },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.{test,spec}.{js,jsx,ts,tsx}"],
    globals: true,
    setupFiles: "./src/test/setup.ts",
  },
  plugins: [
    react(
      mode === 'development'
        ? {
            babel: {
              plugins: ['react-dev-locator'],
            },
          }
        : undefined,
    ),
    tsconfigPaths()
  ],
}))
