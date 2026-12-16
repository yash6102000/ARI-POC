/**
 * Server-side LLM route, mounted inside the Vite dev / preview server.
 * The browser calls /api/llm/*; only this code sees the API keys (from .env.local).
 * Provider chain: Gemini → Grok → (client falls back to the rules template).
 */
import type { Plugin } from 'vite';
import { callLLM, providersOf, type LlmConfig } from '../src/llm/providers.ts';
import { DRAFT_SCHEMA, DRAFT_SYSTEM, JUDGE_SCHEMA, JUDGE_SYSTEM, draftPrompt, judgePrompt, type DraftInput, type JudgeInput } from '../src/llm/prompts.ts';

export function llmPlugin(cfg: LlmConfig): Plugin {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handler = async (req: any, res: any, next: () => void) => {
    const url: string = req.url ?? '';
    if (!url.startsWith('/api/llm')) return next();
    const send = (code: number, obj: unknown) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(obj));
    };
    const providers = providersOf(cfg);
    if (url === '/api/llm/status')
      return send(200, { enabled: providers.length > 0, providers, model: cfg.gemini?.key ? cfg.gemini.model : cfg.grok?.model || 'grok (auto)' });
    if (req.method !== 'POST') return send(405, { error: 'POST only' });
    if (!providers.length) return send(503, { error: 'No LLM key set in .env.local (GEMINI_API_KEY or XAI_API_KEY)' });

    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 500_000) return send(413, { error: 'Request too large' });
    }
    try {
      const input = JSON.parse(raw);
      if (url === '/api/llm/draft') {
        const r = await callLLM(cfg, { system: DRAFT_SYSTEM, prompt: draftPrompt(input as DraftInput), schema: DRAFT_SCHEMA, temperature: 0.3 });
        return send(200, { ...(r.data as object), model: r.model, provider: r.provider });
      }
      if (url === '/api/llm/judge') {
        const r = await callLLM(cfg, { system: JUDGE_SYSTEM, prompt: judgePrompt(input as JudgeInput), schema: JUDGE_SCHEMA, temperature: 0 });
        return send(200, { ...(r.data as object), model: r.model, provider: r.provider });
      }
      return send(404, { error: 'Unknown LLM route' });
    } catch (e) {
      return send(502, { error: String((e as Error).message ?? e).slice(0, 400) });
    }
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
