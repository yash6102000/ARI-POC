/**
 * Provider chain, server-side only: Gemini (primary model → fallback models) → Grok (if XAI_API_KEY) → error.
 * The caller then falls back to the rules template, so the app always works.
 */
import { callGemini } from './gemini';
import { callGrok } from './grok';

export interface LlmConfig {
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
  if (cfg.gemini?.key) {
    try {
      const r = await callGemini<T>({ apiKey: cfg.gemini.key, model: cfg.gemini.model, fallbacks: cfg.gemini.fallbacks, ...req });
      return { ...r, provider: 'gemini' };
    } catch (e) {
      errors.push(`Gemini: ${(e as Error).message}`);
    }
  }
  if (cfg.grok?.key) {
    try {
      const r = await callGrok<T>({ apiKey: cfg.grok.key, model: cfg.grok.model, ...req });
      return { ...r, provider: 'grok' };
    } catch (e) {
      errors.push(`Grok: ${(e as Error).message}`);
    }
  }
  throw new Error(errors.length ? errors.join(' | ').slice(0, 400) : 'No LLM provider configured (set GEMINI_API_KEY and/or XAI_API_KEY in .env.local)');
}
