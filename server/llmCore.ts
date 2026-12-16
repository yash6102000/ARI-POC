/**
 * The /api/llm/* logic, shared by the Vite dev server (llmPlugin.ts) and the Vercel function (vercelEntry.ts).
 * Only server code sees the API keys. Provider chain: Gemini → Grok → (client falls back to the rules template).
 */
import { callLLM, providersOf, type LlmConfig } from '../src/llm/providers.ts';
import { DRAFT_SCHEMA, DRAFT_SYSTEM, JUDGE_SCHEMA, JUDGE_SYSTEM, draftPrompt, judgePrompt, type DraftInput, type JudgeInput } from '../src/llm/prompts.ts';

export const MAX_BODY = 500_000;

export interface LlmResult {
  status: number;
  body: unknown;
}

/** Reads the provider config from environment variables (process.env on Vercel, loadEnv() in Vite). */
export function configFromEnv(env: Record<string, string | undefined>): LlmConfig {
  return {
    // Vercel stops the function at 120 s (vercel.json), so the model chain must finish well before that.
    budgetMs: Number(env.LLM_BUDGET_MS) > 0 ? Number(env.LLM_BUDGET_MS) : 100_000,
    gemini: {
      key: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL || 'gemini-flash-latest',
      fallbacks: (env.GEMINI_FALLBACK_MODELS || 'gemini-flash-lite-latest').split(',').map((m) => m.trim()).filter(Boolean),
    },
    // Second provider, used when every Gemini model fails (quota, outage). Needs an xAI key.
    grok: { key: env.XAI_API_KEY, model: env.XAI_MODEL },
  };
}

/** path is the request path without query string, e.g. "/api/llm/draft". body is the parsed JSON (or undefined). */
export async function handleLlm(cfg: LlmConfig, path: string, method: string, body: unknown): Promise<LlmResult> {
  const providers = providersOf(cfg);
  if (path === '/api/llm/status')
    return { status: 200, body: { enabled: providers.length > 0, providers, model: cfg.gemini?.key ? cfg.gemini.model : cfg.grok?.model || 'grok (auto)' } };
  if (method !== 'POST') return { status: 405, body: { error: 'POST only' } };
  if (!providers.length) return { status: 503, body: { error: 'No LLM key set (GEMINI_API_KEY or XAI_API_KEY)' } };
  try {
    if (path === '/api/llm/draft') {
      const r = await callLLM(cfg, { system: DRAFT_SYSTEM, prompt: draftPrompt(body as DraftInput), schema: DRAFT_SCHEMA, temperature: 0.3 });
      return { status: 200, body: { ...(r.data as object), model: r.model, provider: r.provider } };
    }
    if (path === '/api/llm/judge') {
      const r = await callLLM(cfg, { system: JUDGE_SYSTEM, prompt: judgePrompt(body as JudgeInput), schema: JUDGE_SCHEMA, temperature: 0 });
      return { status: 200, body: { ...(r.data as object), model: r.model, provider: r.provider } };
    }
    return { status: 404, body: { error: 'Unknown LLM route' } };
  } catch (e) {
    return { status: 502, body: { error: String((e as Error).message ?? e).slice(0, 400) } };
  }
}

/** Reads and parses a JSON request body from a Node request stream. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readJson(req: any): Promise<{ ok: true; value: unknown } | { ok: false; status: number; error: string }> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return { ok: false, status: 413, error: 'Request too large' };
  }
  if (!raw) return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, error: 'Body is not valid JSON' };
  }
}
