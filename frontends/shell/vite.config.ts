import { federation } from '@module-federation/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * The shell (Module Federation host application). It knows only WHERE the two remote micro
 * frontends are published; their code is downloaded at runtime from their own containers,
 * so each team can redeploy its part without rebuilding the shell.
 */
export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'shell',
      remotes: {
        quizHost: { type: 'module', name: 'quizHost', entry: '/mfe/host/remoteEntry.js' },
        quizPlayer: { type: 'module', name: 'quizPlayer', entry: '/mfe/player/remoteEntry.js' },
      },
      shared: { react: { singleton: true }, 'react-dom': { singleton: true } },
      dts: false,
    }),
  ],
  build: { target: 'esnext' },
});
