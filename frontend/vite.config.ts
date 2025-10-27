import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/debate': 'http://localhost:8000',
      '/agents': 'http://localhost:8000',
      '/batch': 'http://localhost:8000',
      '/analytics': 'http://localhost:8000',
    },
  },
});
