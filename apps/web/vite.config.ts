import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const api = process.env['API_URL'] ?? 'http://localhost:7250';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 7251,
    proxy: { '/api': api, '/dev': api, '/healthz': api },
  },
  build: { target: 'es2022', sourcemap: true },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
