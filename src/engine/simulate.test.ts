import { describe, expect, it } from 'vitest';
import { simulate } from './simulate';
import { TRUTH_LABEL } from '../data/stream';

const show = (r: ReturnType<typeof simulate>) => {
  const lines = [`\n=== mode: ${r.mode} ===`];
  for (const st of r.steps)
    lines.push(`${st.item.id.padEnd(4)} ${st.item.dir === 'in' ? '←' : '→'} ${st.item.from.email.padEnd(32)} ${String(st.cls).padEnd(12)} ${st.verdict.padEnd(17)} ${st.human ?? ''}  | ${st.item.note}`);
  lines.push('\nEnquiries built:');
  for (const e of r.enquiries) lines.push(`  ${e.title}  [${e.threads} threads, ${e.emails} emails]  truth: ${e.truths.map((t) => TRUTH_LABEL[t] ?? t).join(' + ')}`);
  lines.push(`\nwrong attach ${r.wrongAttach} · duplicates ${r.duplicates} · auto-correct ${r.autoCorrect} · review ${r.reviewItems} (confirm ${r.humanConfirms} / correct ${r.humanCorrections}) · perfect ${r.perfect}`);
  return lines.join('\n');
};

describe('email stream replay from an empty inbox', () => {
  for (const mode of ['live', 'end'] as const) {
    it(`${mode}: builds exactly one enquiry per real conversation, never attaches to the wrong one`, () => {
      const r = simulate(mode);
      if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SHOW_SIM) console.log(show(r));
      expect(r.wrongAttach, show(r)).toBe(0);
      expect(r.perfect, show(r)).toBe(true);
    });
  }
});
