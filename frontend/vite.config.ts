import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Fixed port because the backend whitelists exactly this origin in CORS.
    // strictPort stops Vite from silently hopping to 5174 and breaking CORS.
    port: 5173,
    strictPort: true,
  },
});
