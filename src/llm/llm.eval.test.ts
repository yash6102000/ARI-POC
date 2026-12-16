/**
 * LLM evaluation: calls the real Gemini API. Skipped in `npm test`; run with `npm run eval:llm`.
 * 1. Second opinion: for every scenario that is not settled by email headers, does Gemini put the email in the
 *    right place, and does it ever merge an email into the wrong enquiry?
 * 2. Drafts: for every enquiry with something to answer, is every amount and date in Gemini's draft and summary
 *    backed by the emails?
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { seed } from '../data/seed';
import { EVAL_BASE } from '../engine/evals';
import { runLinker } from '../engine/linker';
import { SCENARIOS } from '../engine/scenarios';
import { checkCitation, draftBasis, draftGuardrails, draftInput, grounding, makeDraft } from '../engine/assist';
import { callLLM } from './providers';
import { judgeInput } from './inputs';
import { DRAFT_SCHEMA, DRAFT_SYSTEM, JUDGE_SCHEMA, JUDGE_SYSTEM, draftPrompt, judgePrompt, type DraftOutput, type JudgeOutput } from './prompts';

const env = Object.fromEntries(
  (() => {
    try {
      return readFileSync('.env.local', 'utf8').split('\n');
    } catch {
      return [] as string[];
    }
  })()
    .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/))
    .filter(Boolean)
    .map((m) => [m![1], m![2]]),
);
const KEY = process.env.GEMINI_API_KEY ?? env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL ?? env.GEMINI_MODEL ?? 'gemini-flash-latest';
const FALLBACKS = (process.env.GEMINI_FALLBACK_MODELS ?? env.GEMINI_FALLBACK_MODELS ?? 'gemini-flash-lite-latest').split(',').map((m) => m.trim()).filter(Boolean);
const XAI = process.env.XAI_API_KEY ?? env.XAI_API_KEY;
const RUN = !!process.env.RUN_LLM_EVAL && (!!KEY || !!XAI);
const CFG = { gemini: { key: KEY, model: MODEL, fallbacks: FALLBACKS }, grok: { key: XAI, model: process.env.XAI_MODEL ?? env.XAI_MODEL } };

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]!);
    }
  }));
  return out;
}

it.skipIf(!RUN)('LLM eval (Gemini)', { timeout: 900_000 }, async () => {
  const date = new Date(EVAL_BASE).toISOString();
  let model = MODEL;
  const used = new Set<string>();

  // ---------- 1. second opinion ----------
  const judged = await pool(
    SCENARIOS.filter((sc) => !sc.expect.cls.includes('header_match')),
    2,
    async (sc) => {
      const s = seed(EVAL_BASE);
      const input = { ...sc.build(s), date };
      const d = runLinker(input, s);
      try {
        const r = await callLLM<JudgeOutput>(CFG, { system: JUDGE_SYSTEM, prompt: judgePrompt(judgeInput(s, input, d)), schema: JUDGE_SCHEMA, temperature: 0 });
        model = r.model;
        used.add(r.model);
        const j = r.data;
        const exp = sc.expect.enquiryId;
        const same = j.verdict === 'same_conversation';
        const correct = exp ? same && j.enquiry_id === exp : !same || j.red_flags.length > 0;
        const wrongMerge = same && (exp ? j.enquiry_id !== exp : j.red_flags.length === 0);
        return { id: sc.id, name: sc.name, category: sc.category, expected: exp ?? 'not an existing enquiry', rules: d.cls, verdict: j.verdict, enquiryId: j.enquiry_id, confidence: j.confidence, correct, wrongMerge, reasons: j.reasons, redFlags: j.red_flags };
      } catch (e) {
        return { id: sc.id, name: sc.name, category: sc.category, expected: sc.expect.enquiryId ?? '-', rules: d.cls, verdict: 'error', enquiryId: null, confidence: 'low', correct: false, wrongMerge: false, reasons: [String((e as Error).message)], redFlags: [] };
      }
    },
  );

  // ---------- 2. drafts ----------
  const s = seed(EVAL_BASE);
  const targets = s.enquiries.filter((e) => draftBasis(s, e));
  const drafts = await pool(targets, 2, async (enq) => {
    const base = makeDraft(s, enq);
    try {
      const r = await callLLM<DraftOutput>(CFG, { system: DRAFT_SYSTEM, prompt: draftPrompt(draftInput(s, enq, base)), schema: DRAFT_SCHEMA, temperature: 0.3 });
      used.add(r.model);
      const body = r.data.draft.trim();
      const d = { ...base, body, generated: body, source: 'llm' as const };
      const gd = grounding(s, enq, d, body);
      const gs = grounding(s, enq, d, `${r.data.summary}\n${r.data.reason}`);
      const blocks = draftGuardrails(s, enq, d, body).filter((g) => g.severity === 'block' && g.id !== 'unconfirmed_link').map((g) => g.label);
      const ungrounded = [...new Set([...gd.ungroundedAmounts, ...gs.ungroundedAmounts].map((a) => `₹${a.toLocaleString('en-IN')}`).concat(gd.ungroundedDates, gs.ungroundedDates))];
      const cites = (r.data.citations ?? []).map((c) => checkCitation(s, enq, c));
      return { enquiry: enq.title, citations: cites.length, citationsCorrect: cites.filter((c) => c.ok).length, words: body.split(/\s+/).length, amounts: gd.amounts.length + gs.amounts.length, ungrounded, blocks, grounded: ungrounded.length === 0 && blocks.length === 0, summary: r.data.summary, draft: body };
    } catch (e) {
      return { enquiry: enq.title, words: 0, amounts: 0, ungrounded: [], blocks: [String((e as Error).message)], grounded: false, summary: '', draft: '' };
    }
  });

  const n = judged.length;
  const result = {
    ran: true,
    ranAt: new Date().toISOString(),
    model: [...used].join(', ') || model,
    judge: {
      n,
      accuracy: judged.filter((j) => j.correct).length / n,
      wrongMerges: judged.filter((j) => j.wrongMerge).length,
      unsure: judged.filter((j) => j.verdict === 'unsure').length,
      errors: judged.filter((j) => j.verdict === 'error').length,
      reviewCases: judged.filter((j) => j.rules === 'review').length,
      reviewHelped: judged.filter((j) => j.rules === 'review' && j.correct && j.confidence === 'high').length,
      cases: judged,
    },
    drafts: {
      n: drafts.length,
      completed: drafts.filter((d) => d.draft).length,
      grounded: drafts.filter((d) => d.grounded).length,
      citations: drafts.reduce((n, d) => n + ((d as { citations?: number }).citations ?? 0), 0),
      citationsCorrect: drafts.reduce((n, d) => n + ((d as { citationsCorrect?: number }).citationsCorrect ?? 0), 0),
      cases: drafts,
    },
  };
  writeFileSync('src/llm/llm-eval-results.json', JSON.stringify(result, null, 2));
  console.log(
    `\nLLM EVAL (${model})\n second opinion: ${result.judge.accuracy * 100 | 0}% correct of ${n}, wrong merges ${result.judge.wrongMerges}, unsure ${result.judge.unsure}, errors ${result.judge.errors}\n` +
      ` review items it settled with high confidence: ${result.judge.reviewHelped}/${result.judge.reviewCases}\n drafts grounded: ${result.drafts.grounded}/${result.drafts.n}\n`,
  );
  for (const j of judged.filter((x) => !x.correct)) console.log(' MISS', j.id, j.verdict, j.enquiryId, j.confidence, '|', j.reasons.join(' / '));
  for (const d of drafts.filter((x) => !x.grounded)) console.log(' UNGROUNDED', d.enquiry, d.ungrounded.join(','), d.blocks.join(','));
});
