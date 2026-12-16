import { federation } from '@module-federation/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Remote micro frontend "quizPlayer": built and deployed on its own (its own container), served
 * by nginx under /mfe/player/. It exposes its root component; the shell loads remoteEntry.js
 * at runtime and shares one copy of React with it. index.html also runs it standalone.
 */
export default defineConfig({
  base: '/mfe/player/',
  plugins: [
    react(),
    federation({
      name: 'quizPlayer',
      filename: 'remoteEntry.js',
      exposes: { './App': './src/App.tsx' },
      shared: { react: { singleton: true }, 'react-dom': { singleton: true } },
      dts: false,
    }),
  ],
  build: { target: 'esnext' },
});
