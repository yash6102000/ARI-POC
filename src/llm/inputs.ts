import type { Addr, LinkDecision, State } from '../types';
import type { JudgeInput } from './prompts';
import { contextPacket } from '../engine/assist';
import { artistOf } from '../engine/select';
import { pct } from '../lib/format';

const fmt = (a: Addr[]) => a.map((x) => `${x.name} <${x.email}>`).join(', ');

/** What the second-opinion endpoint receives: the email, the top 3 candidates' conversations, and the rules' verdict. */
export function judgeInput(
  s: State,
  email: { from: Addr; to: Addr[]; cc?: Addr[]; subject: string; body: string },
  d: LinkDecision,
): JudgeInput {
  const cands = d.candidates.slice(0, 3).flatMap((c) => {
    const e = s.enquiries.find((x) => x.id === c.enquiryId);
    return e
      ? [{ id: e.id, title: e.title, artist: artistOf(s, e)?.name ?? 'unknown', brand: e.brandName, status: e.status, context: contextPacket(s, e).slice(0, 3500) }]
      : [];
  });
  const top = d.candidates[0];
  return {
    email: { from: `${email.from.name} <${email.from.email}>`, to: fmt(email.to), cc: fmt(email.cc ?? []), subject: email.subject, body: email.body.slice(0, 4000) },
    candidates: cands,
    rules: [
      `decision: ${d.cls}${top ? `, best match ${top.enquiryId} at ${pct(top.score)}` : ''}`,
      d.resolved ? `who: ${d.resolved.identity}; artist: ${d.resolved.artistVia}; company: ${d.resolved.brandVia}` : '',
      d.guardrails.length ? `checks: ${d.guardrails.map((g) => g.label).join('; ')}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
