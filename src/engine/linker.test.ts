import { describe, expect, it } from 'vitest';
import { evaluate } from './evals';
import { parseAmounts, splitQuoted, parseForward } from './text';

describe('text helpers', () => {
  it('parses Indian amounts', () => {
    expect(parseAmounts('budget ₹1,77,000 and 9.4L, Rs 50k')).toEqual([177000, 940000, 50000]);
  });
  it('splits quoted history', () => {
    const r = splitQuoted('New text\n\nOn 13 May, A <a@b.com> wrote:\n> old');
    expect(r.fresh).toBe('New text');
    expect(r.quoted).toContain('old');
  });
  it('parses forwarded headers', () => {
    const f = parseForward('fyi\n---------- Forwarded message ---------\nFrom: X Y <x@y.com>\nSubject: Hi\n\nBody');
    expect(f?.from?.email).toBe('x@y.com');
    expect(f?.content).toBe('Body');
  });
});

describe('linker evals', () => {
  const r = evaluate();
  for (const c of r.cases) {
    it(`${c.scenario.id} → ${c.scenario.expect.cls.join('|')}`, () => {
      expect(c.unsafe, 'unsafe auto-link').toBe(false);
      expect(c.pass, `got ${c.decision.cls} ${c.target} @ ${c.decision.confidence}`).toBe(true);
    });
  }
  it('never auto-links to the wrong enquiry', () => expect(r.unsafe).toBe(0));
});
