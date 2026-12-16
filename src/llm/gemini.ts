/**
 * Minimal Gemini client (generateContent with a JSON schema). Runs server-side only:
 * from the Vite dev-server route (server/llmPlugin.ts) and from the LLM eval. Never import it into the page.
 */
export interface GeminiCall {
  apiKey: string;
  /** Primary model, then fallbacks tried in order on rate limits, overload or timeouts. */
  model: string;
  fallbacks?: string[];
  system: string;
  prompt: string;
  schema: object;
  temperature?: number;
  timeoutMs?: number;
}

const RETRYABLE = /quota|rate|high demand|overloaded|unavailable|timed out|429|503|500/i;

/** Tries the primary model, then each fallback, on rate limits / overload / timeouts. Other errors fail fast. */
export async function callGemini<T>(c: GeminiCall): Promise<{ data: T; model: string }> {
  const models = [c.model, ...(c.fallbacks ?? [])].filter((m, i, a) => m && a.indexOf(m) === i);
  let last: Error = new Error('No model configured');
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await callOnce<T>({ ...c, model });
      } catch (e) {
        last = e as Error;
        if (!RETRYABLE.test(last.message)) throw last;
        // A daily quota won't clear in seconds: move to the next model. Overload / timeouts: one short retry.
        if (/quota/i.test(last.message)) break;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }
  throw last;
}

async function callOnce<T>(c: GeminiCall): Promise<{ data: T; model: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), c.timeoutMs ?? 90_000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:generateContent`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: c.system }] },
        contents: [{ role: 'user', parts: [{ text: c.prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: c.schema, temperature: c.temperature ?? 0.2 },
      }),
    });
    const body = (await res.json()) as {
      error?: { message?: string };
      modelVersion?: string;
      promptFeedback?: { blockReason?: string };
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    };
    if (!res.ok) throw new Error(body.error?.message ?? `Gemini HTTP ${res.status}`);
    const text = (body.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('');
    if (!text) throw new Error(body.promptFeedback?.blockReason ? `Gemini blocked the request: ${body.promptFeedback.blockReason}` : 'Gemini returned no text');
    return { data: JSON.parse(text) as T, model: body.modelVersion ?? c.model };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('Gemini timed out');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
