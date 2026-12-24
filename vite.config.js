import { defineConfig } from 'vite';

// GitHub Pages: https://<kullanıcı>.github.io/ai-native-tuval/
export default defineConfig({
  base: process.env.VITE_BASE ?? '/ai-native-tuval/',
  test: { include: ['tests/**/*.test.js'], environment: 'node' },
});
