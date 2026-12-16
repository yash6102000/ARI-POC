import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { llmPlugin } from './server/llmPlugin.ts';
import { configFromEnv } from './server/llmCore.ts';

export default defineConfig(({ mode }) => {
  // Loads .env / .env.local for the SERVER only. Nothing without a VITE_ prefix reaches the browser bundle.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      react(),
      llmPlugin(configFromEnv(env)),
    ],
    server: { port: 5173 },
  };
});
