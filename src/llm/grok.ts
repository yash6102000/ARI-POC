/**
 * xAI Grok client (OpenAI-compatible chat completions). Server-side only, like gemini.ts.
 * Model: XAI_MODEL, or discovered from /v1/models (prefers a fast/mini Grok model).
 */
export interface GrokCall {
  apiKey: string;
  model?: string;
  system: string;
  prompt: string;
  /** Our Gemini-style schema (OBJECT/STRING…); converted to JSON Schema here. */
  schema: object;
  temperature?: number;
  timeoutMs?: number;
}

const BASE = 'https://api.x.ai/v1';
let discovered: Promise<string> | null = null;

/** Gemini schema (type: 'OBJECT', nullable) → standard JSON Schema (type: 'object', ['string','null']). */
export function toJsonSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(toJsonSchema);
  if (!s || typeof s !== 'object') return s;
  const o = s as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === 'nullable') continue;
    if (k === 'type' && typeof v === 'string') out.type = o.nullable ? [v.toLowerCase(), 'null'] : v.toLowerCase();
    else out[k] = toJsonSchema(v);
  }
  if (out.type === 'object' || (Array.isArray(out.type) && out.type[0] === 'object')) out.additionalProperties = false;
  return out;
}

async function pickModel(apiKey: string): Promise<string> {
  discovered ??= fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` } })
    .then((r) => r.json())
    .then((d: { data?: { id: string }[] }) => {
      const ids = (d.data ?? []).map((m) => m.id).filter((id) => /grok/i.test(id) && !/image|vision|imagine|video|tts/i.test(id));
      return ids.find((id) => /fast|mini/i.test(id)) ?? ids[0] ?? 'grok-4.3';
    })
    .catch(() => 'grok-4.3');
  return discovered;
}

export async function callGrok<T>(c: GrokCall): Promise<{ data: T; model: string }> {
  const model = c.model || (await pickModel(c.apiKey));
  const ask = async (format: object, extra = '') => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), c.timeoutMs ?? 90_000);
    try {
      const res = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` },
        body: JSON.stringify({
          model,
          temperature: c.temperature ?? 0.2,
          messages: [
            { role: 'system', content: c.system + extra },
            { role: 'user', content: c.prompt },
          ],
          response_format: format,
        }),
      });
      const body = (await res.json()) as { error?: { message?: string } | string; model?: string; choices?: { message?: { content?: string } }[] };
      if (!res.ok) throw Object.assign(new Error(typeof body.error === 'string' ? body.error : (body.error?.message ?? `Grok HTTP ${res.status}`)), { status: res.status });
      const text = body.choices?.[0]?.message?.content ?? '';
      if (!text) throw new Error('Grok returned no text');
      return { data: JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')) as T, model: body.model ?? model };
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new Error('Grok timed out');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    return await ask({ type: 'json_schema', json_schema: { name: 'result', strict: true, schema: toJsonSchema(c.schema) } });
  } catch (e) {
    // Some models don't accept json_schema: fall back to plain JSON mode with the schema spelled out.
    if ((e as { status?: number }).status !== 400) throw e;
    return ask({ type: 'json_object' }, `\n\nReturn ONLY a JSON object matching this JSON Schema:\n${JSON.stringify(toJsonSchema(c.schema))}`);
  }
}
