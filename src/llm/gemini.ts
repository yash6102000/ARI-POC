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
  /** Per-request cap. Default 90 s. */
  timeoutMs?: number;
  /** Total time for the whole model chain, so a slow primary still leaves time for the fallback. Default 100 s. */
  budgetMs?: number;
}

/** A non-last model gets at most this long (and at most 60% of the time left), so the fallback always gets its turn. */
const PRIMARY_CAP_MS = 25_000;

const RETRYABLE = /quota|rate|high demand|overloaded|unavailable|timed out|429|503|500/i;

/**
 * Tries the primary model, then each fallback, on rate limits / overload / timeouts. Other errors fail fast.
 * The whole chain fits in budgetMs: a timeout moves straight to the next model instead of retrying the slow one.
 */
export async function callGemini<T>(c: GeminiCall): Promise<{ data: T; model: string }> {
  const models = [c.model, ...(c.fallbacks ?? [])].filter((m, i, a) => m && a.indexOf(m) === i);
  const deadline = Date.now() + (c.budgetMs ?? 100_000);
  let last: Error = new Error('No model configured');
  for (const [mi, model] of models.entries()) {
    const isLast = mi === models.length - 1;
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining < 3_000) throw new Error(`Gemini: out of time (${last.message})`);
      const timeoutMs = Math.min(c.timeoutMs ?? 90_000, remaining - 500, isLast ? Infinity : Math.min(PRIMARY_CAP_MS, remaining * 0.6));
      const t0 = Date.now();
      try {
        return await callOnce<T>({ ...c, model, timeoutMs });
      } catch (e) {
        last = e as Error;
        // Server log only (Vercel / terminal): which model failed, how fast, and why. Never the key or the prompt.
        console.warn(`[gemini] ${model} attempt ${attempt + 1} failed after ${Date.now() - t0} ms: ${last.message.slice(0, 200)}`);
        if (!RETRYABLE.test(last.message)) throw last;
        // A daily quota won't clear in seconds, and a timed-out model is unlikely to be faster: next model.
        if (/quota|timed out/i.test(last.message)) break;
        // Overload / rate limit: one short retry, if there is time for it.
        if (attempt === 0 && deadline - Date.now() > 15_000) await new Promise((r) => setTimeout(r, 1500));
        else break;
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
