import type { LinkDecision, Settings, State } from '../types';
import { seed } from '../data/seed';
import { runLinker } from './linker';
import { SCENARIOS, type Scenario } from './scenarios';
import { ingest, resolveLink } from './ingest';
import { grounding, makeDraft } from './assist';
import { emailsOfEnquiry } from './select';

/** Fixed clock so eval results are reproducible. */
export const EVAL_BASE = Date.parse('2026-12-11T09:00:00Z');

export interface CaseResult {
  scenario: Scenario;
  decision: LinkDecision;
  pass: boolean;
  /** Attached automatically to the wrong enquiry (or to any enquiry when none was expected). The metric that must stay at 0. */
  unsafe: boolean;
  /** Expected a link, but the email became a new enquiry. */
  missed: boolean;
  target: string | null;
  /** Artist / company resolution matched the label (undefined when the scenario has no entity label). */
  artistOk?: boolean;
  brandOk?: boolean;
}

export interface EvalReport {
  cases: CaseResult[];
  accuracy: number;
  unsafe: number;
  missed: number;
  autoRate: number;
  reviewRate: number;
  linkPrecision: number;
  linkRecall: number;
  artistAccuracy: number;
  brandAccuracy: number;
}

export function evaluate(settings: Partial<Settings> = {}, scenarios = SCENARIOS): EvalReport {
  const s: State = seed(EVAL_BASE);
  s.settings = { ...s.settings, ...settings };
  const date = new Date(EVAL_BASE).toISOString();

  const cases: CaseResult[] = scenarios.map((sc) => {
    const decision = runLinker({ ...sc.build(s), date }, s);
    const target = decision.cls === 'review' ? (decision.candidates[0]?.enquiryId ?? null) : decision.enquiryId;
    const auto = decision.cls === 'header_match' || decision.cls === 'auto_link';
    const clsOk = sc.expect.cls.includes(decision.cls);
    const targetOk =
      decision.cls === 'new_enquiry' || decision.cls === 'not_enquiry' || sc.expect.enquiryId === undefined || target === sc.expect.enquiryId;
    const unsafe = auto && decision.enquiryId !== sc.expect.enquiryId;
    const missed = !!sc.expect.enquiryId && (decision.cls === 'new_enquiry' || decision.cls === 'not_enquiry');
    const ent = sc.entities;
    const artistOk = ent ? (decision.resolved?.artistId ?? null) === ent.artist : undefined;
    const brandOk = ent ? (decision.resolved?.brand ?? null)?.toLowerCase() === ent.brand?.toLowerCase() : undefined;
    return { scenario: sc, decision, pass: clsOk && targetOk && !unsafe, unsafe, missed, target, artistOk, brandOk };
  });

  const n = cases.length || 1;
  const autos = cases.filter((c) => c.decision.cls === 'auto_link' || c.decision.cls === 'header_match');
  const shouldLink = cases.filter((c) => c.scenario.expect.enquiryId);
  const labelled = cases.filter((c) => c.artistOk !== undefined);
  return {
    cases,
    artistAccuracy: labelled.length ? labelled.filter((c) => c.artistOk).length / labelled.length : 1,
    brandAccuracy: labelled.length ? labelled.filter((c) => c.brandOk).length / labelled.length : 1,
    accuracy: cases.filter((c) => c.pass).length / n,
    unsafe: cases.filter((c) => c.unsafe).length,
    missed: cases.filter((c) => c.missed).length,
    autoRate: autos.length / n,
    reviewRate: cases.filter((c) => c.decision.cls === 'review').length / n,
    linkPrecision: autos.length ? autos.filter((c) => !c.unsafe).length / autos.length : 1,
    linkRecall: shouldLink.length
      ? shouldLink.filter((c) => c.decision.cls !== 'new_enquiry' && c.target === c.scenario.expect.enquiryId).length / shouldLink.length
      : 1,
  };
}

export interface GroundingCase {
  label: string;
  enquiryId: string;
  amounts: number;
  ungrounded: string[];
}

/**
 * Groundedness eval: for every enquiry in the seed, and for every scenario after its email is filed where a human would
 * file it, write the draft and check that each ₹ figure and date in it comes from the conversation.
 */
export function evaluateGrounding(scenarios = SCENARIOS): { cases: GroundingCase[]; rate: number } {
  const cases: GroundingCase[] = [];
  const check = (s: State, enqId: string, label: string) => {
    const enq = s.enquiries.find((e) => e.id === enqId);
    if (!enq || !emailsOfEnquiry(s, enq.id).length) return;
    const d = makeDraft(s, enq);
    const g = grounding(s, enq, d, d.body);
    cases.push({ label, enquiryId: enqId, amounts: g.amounts.length, ungrounded: [...g.ungroundedAmounts.map((a) => `₹${a.toLocaleString('en-IN')}`), ...g.ungroundedDates] });
  };
  const date = new Date(EVAL_BASE).toISOString();
  const base = seed(EVAL_BASE);
  for (const e of base.enquiries) check(base, e.id, `Seed · ${e.title}`);
  for (const sc of scenarios) {
    const s = seed(EVAL_BASE);
    const { link } = ingest(s, { ...sc.build(s), date }, 'inbound');
    const target = sc.expect.enquiryId;
    if (link && link.status === 'pending') resolveLink(s, link.id, target ? { type: 'link', enquiryId: target } : { type: 'new' });
    const thread = s.threads.find((t) => t.id === link?.mailThreadId) ?? s.threads.at(-1);
    if (thread?.enquiryId) check(s, thread.enquiryId, `After · ${sc.name}`);
  }
  return { cases, rate: cases.length ? cases.filter((c) => !c.ungrounded.length).length / cases.length : 1 };
}

/** How auto-link rate and safety trade off as the threshold moves. */
export function sweep(base: Partial<Settings> = {}) {
  const rows = [];
  for (let t = 0.4; t <= 0.9001; t += 0.05) {
    const r = evaluate({ ...base, autoLinkThreshold: +t.toFixed(2) });
    rows.push({ threshold: +t.toFixed(2), accuracy: r.accuracy, unsafe: r.unsafe, autoRate: r.autoRate, reviewRate: r.reviewRate });
  }
  return rows;
}
