import process from 'node:process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.VITE_PROXY_TARGET || 'http://localhost:5000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': api, '/uploads': api, '/socket.io': { target: api, ws: true } },
  },
  preview: { port: 5173, proxy: { '/api': api, '/uploads': api, '/socket.io': { target: api, ws: true } } },
  build: {
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom', 'react-router-dom'], ui: ['@mantine/core', '@mantine/hooks', '@mantine/notifications'], data: ['@tanstack/react-query', 'axios', 'socket.io-client'] } } },
  },
});
