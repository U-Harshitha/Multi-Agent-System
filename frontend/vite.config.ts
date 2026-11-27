import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:artifact` produces one self-contained HTML file (dist-artifact/)
// that runs the whole trial in the browser, used for the hosted live preview.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'artifact' ? [react(), viteSingleFile()] : [react()],
  build: { outDir: mode === 'artifact' ? 'dist-artifact' : 'dist' },
  server: {
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:8000' },
  },
}));
