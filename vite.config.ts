import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { llmPlugin } from './server/llmPlugin.ts';

export default defineConfig(({ mode }) => {
  // Loads .env / .env.local for the SERVER only. Nothing without a VITE_ prefix reaches the browser bundle.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      react(),
      llmPlugin({
        gemini: {
          key: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL || 'gemini-flash-latest',
          fallbacks: (env.GEMINI_FALLBACK_MODELS || 'gemini-flash-lite-latest').split(',').map((m) => m.trim()).filter(Boolean),
        },
        // Second provider, used when every Gemini model fails (quota, outage). Needs an xAI key.
        grok: { key: env.XAI_API_KEY, model: env.XAI_MODEL },
      }),
    ],
    server: { port: 5173 },
  };
});
