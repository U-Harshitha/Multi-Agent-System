import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:artifact` produces one self-contained HTML file (dist-artifact/)
// that runs the whole trial in the browser, used for the hosted live preview.
export default defineConfig(({ mode }) => ({
  // VITE_BASE_PATH=/courtroom/ when the app is served behind the portfolio at /courtroom
  base: mode === 'artifact' ? './' : process.env.VITE_BASE_PATH || '/',
  plugins: mode === 'artifact' ? [react(), viteSingleFile()] : [react()],
  build: { outDir: mode === 'artifact' ? 'dist-artifact' : 'dist' },
  server: {
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:8000' },
  },
}));
