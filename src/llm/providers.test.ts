import { afterEach, describe, expect, it, vi } from 'vitest';
import { callLLM } from './providers';
import { toJsonSchema } from './grok';
import { JUDGE_SCHEMA } from './prompts';

const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
afterEach(() => vi.unstubAllGlobals());

describe('provider chain', () => {
  it('converts the Gemini schema to JSON Schema for Grok', () => {
    const j = toJsonSchema(JUDGE_SCHEMA) as { type: string; additionalProperties: boolean; properties: Record<string, { type: unknown }> };
    expect(j.type).toBe('object');
    expect(j.additionalProperties).toBe(false);
    expect(j.properties.enquiry_id!.type).toEqual(['string', 'null']);
    expect(j.properties.reasons!.type).toBe('array');
  });

  it('Gemini out of quota on every model → Grok answers', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('generativelanguage')) return json(429, { error: { message: 'You exceeded your current quota' } });
      if (url.endsWith('/models')) return json(200, { data: [{ id: 'grok-4.3' }, { id: 'grok-4.3-fast' }, { id: 'grok-imagine' }] });
      return json(200, { model: 'grok-4.3-fast', choices: [{ message: { content: '{"verdict":"unsure","enquiry_id":null,"confidence":"low","reasons":[],"red_flags":[]}' } }] });
    }));
    const r = await callLLM<{ verdict: string }>(
      { gemini: { key: 'g', model: 'gemini-flash-latest', fallbacks: ['gemini-flash-lite-latest'] }, grok: { key: 'x' } },
      { system: 's', prompt: 'p', schema: JUDGE_SCHEMA },
    );
    expect(r.provider).toBe('grok');
    expect(r.model).toBe('grok-4.3-fast');
    expect(r.data.verdict).toBe('unsure');
    expect(calls.filter((u) => u.includes('generativelanguage'))).toHaveLength(2); // both Gemini models tried
  });

  it('Grok rejecting json_schema → retries in JSON mode', async () => {
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? '{}');
      if (body.response_format?.type === 'json_schema') return json(400, { error: 'response_format json_schema not supported' });
      n++;
      return json(200, { model: 'grok-x', choices: [{ message: { content: '```json\n{"verdict":"new_enquiry","enquiry_id":null,"confidence":"high","reasons":["r"],"red_flags":[]}\n```' } }] });
    }));
    const r = await callLLM<{ verdict: string }>({ grok: { key: 'x', model: 'grok-x' } }, { system: 's', prompt: 'p', schema: JUDGE_SCHEMA });
    expect(r.data.verdict).toBe('new_enquiry');
    expect(n).toBe(1);
  });

  it('no provider configured → clear error (the app then uses the template)', async () => {
    await expect(callLLM({}, { system: 's', prompt: 'p', schema: {} })).rejects.toThrow(/No LLM provider configured/);
  });
});
