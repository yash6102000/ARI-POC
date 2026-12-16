/**
 * Provider chain, server-side only: Gemini (primary model → fallback models) → Grok (if XAI_API_KEY) → error.
 * The caller then falls back to the rules template, so the app always works.
 */
import { callGemini } from './gemini';
import { callGrok } from './grok';

export interface LlmConfig {
  /** Total time for one request across all providers. Keep it under the host's limit (Vercel: maxDuration 120 s). */
  budgetMs?: number;
  gemini?: { key?: string; model: string; fallbacks: string[] };
  grok?: { key?: string; model?: string };
}
export interface LlmRequest {
  system: string;
  prompt: string;
  schema: object;
  temperature?: number;
}

export const providersOf = (cfg: LlmConfig) => [cfg.gemini?.key ? 'gemini' : null, cfg.grok?.key ? 'grok' : null].filter(Boolean) as string[];

export async function callLLM<T>(cfg: LlmConfig, req: LlmRequest): Promise<{ data: T; model: string; provider: string }> {
  const errors: string[] = [];
  const budget = cfg.budgetMs ?? 100_000;
  const deadline = Date.now() + budget;
  if (cfg.gemini?.key) {
    try {
      // Leave a third of the budget for Grok when it is configured.
      const geminiBudget = cfg.grok?.key ? Math.round(budget * 0.66) : budget;
      const r = await callGemini<T>({ apiKey: cfg.gemini.key, model: cfg.gemini.model, fallbacks: cfg.gemini.fallbacks, budgetMs: geminiBudget, ...req });
      return { ...r, provider: 'gemini' };
    } catch (e) {
      errors.push(`Gemini: ${(e as Error).message}`);
    }
  }
  if (cfg.grok?.key && deadline - Date.now() > 5_000) {
    try {
      const r = await callGrok<T>({ apiKey: cfg.grok.key, model: cfg.grok.model, timeoutMs: deadline - Date.now() - 500, ...req });
      return { ...r, provider: 'grok' };
    } catch (e) {
      errors.push(`Grok: ${(e as Error).message}`);
    }
  }
  throw new Error(errors.length ? errors.join(' | ').slice(0, 400) : 'No LLM provider configured (set GEMINI_API_KEY and/or XAI_API_KEY in .env.local)');
}
