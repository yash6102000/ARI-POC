/**
 * Mounts /api/llm/* inside the Vite dev / preview server (local development).
 * On Vercel the same logic runs as a serverless function: see vercelEntry.ts and api/llm/[action].js.
 */
import type { Plugin } from 'vite';
import type { LlmConfig } from '../src/llm/providers.ts';
import { handleLlm, readJson } from './llmCore.ts';

export function llmPlugin(cfg: LlmConfig): Plugin {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handler = async (req: any, res: any, next: () => void) => {
    const path: string = (req.url ?? '').split('?')[0];
    if (!path.startsWith('/api/llm')) return next();
    const send = (code: number, obj: unknown) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(obj));
    };
    let body: unknown;
    if (req.method === 'POST') {
      const parsed = await readJson(req);
      if (!parsed.ok) return send(parsed.status, { error: parsed.error });
      body = parsed.value;
    }
    const r = await handleLlm(cfg, path, req.method ?? 'GET', body);
    send(r.status, r.body);
  };
  return {
    name: 'llm-api',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}
