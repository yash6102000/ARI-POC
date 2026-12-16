import type { DraftInput, DraftOutput, JudgeInput, JudgeOutput } from '../llm/prompts';

/** Browser side: talks to the dev server's /api/llm route. The API key never reaches the page. */
let statusCache: Promise<{ enabled: boolean; model: string; providers?: string[] }> | null = null;
export const llmStatus = () =>
  (statusCache ??= fetch('/api/llm/status')
    .then((r) => (r.ok ? r.json() : { enabled: false, model: '' }))
    .catch(() => ({ enabled: false, model: '' })));

async function post<T>(path: string, body: unknown): Promise<T & { model: string; provider?: string }> {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `LLM route HTTP ${r.status}`);
  return data as T & { model: string; provider?: string };
}

export const llmDraft = (i: DraftInput) => post<DraftOutput>('/api/llm/draft', i);
export const llmJudge = (i: JudgeInput) => post<JudgeOutput>('/api/llm/judge', i);
