import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/body-quest/',
  plugins: [react()],
  build: {
    target: 'es2022',
  },
});
