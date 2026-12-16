import { describe, expect, it } from 'vitest';
import { seed } from '../data/seed';
import { checkCitation, draftGuardrails, makeDraft } from './assist';
import { evaluateGrounding } from './evals';
import { ingest } from './ingest';
import { SCENARIOS } from './scenarios';
import { fuzzyMention } from './text';
import { threadsOf } from './select';

describe('groundedness', () => {
  it('every generated draft is grounded', () => {
    const r = evaluateGrounding();
    expect(r.cases.filter((c) => c.ungrounded.length)).toEqual([]);
    expect(r.cases.length).toBeGreaterThan(20);
  });

  it('blocks an AI draft with an invented amount; downgrades to a warning once a human edits it', () => {
    const s = seed();
    const enq = s.enquiries.find((e) => e.id === 'e1')!;
    const d = makeDraft(s, enq);
    const invented = d.body.replace('₹1,90,000', '₹2,95,000');
    const asAi = { ...d, body: invented, generated: invented };
    expect(draftGuardrails(s, enq, asAi, invented).find((g) => g.id === 'ungrounded_amount')?.severity).toBe('block');
    expect(draftGuardrails(s, enq, d, invented).find((g) => g.id === 'ungrounded_amount')?.severity).toBe('warn');
  });

  it('flags a date the conversation never mentioned', () => {
    const s = seed();
    const enq = s.enquiries.find((e) => e.id === 'e1')!;
    const d = makeDraft(s, enq);
    const body = d.body + '\nShoot confirmed for 14th September.';
    expect(draftGuardrails(s, enq, d, body).some((g) => g.id === 'ungrounded_date')).toBe(true);
  });
});

describe('same-context rules', () => {
  it('tolerates artist typos but not on short names', () => {
    expect(fuzzyMention('for Prateik Kuhaad shoot', 'Prateek Kuhad')).toBe('prateik kuhaad');
    expect(fuzzyMention('anu jain', 'anuv')).toBeNull();
  });

  it('never creates a duplicate enquiry for an open brand × artist', () => {
    const s = seed();
    const n = s.enquiries.length;
    const sc = SCENARIOS.find((x) => x.id === 'agency-on-behalf')!;
    const { link } = ingest(s, sc.build(s), 'inbound');
    expect(link?.cls).toBe('review');
    expect(link?.candidates[0]?.enquiryId).toBe('e1');
    expect(link?.guardrails.some((g) => g.id === 'no_duplicate')).toBe(true);
    expect(s.enquiries).toHaveLength(n);
  });

  it('auto-replies never create an enquiry', () => {
    const s = seed();
    const n = s.enquiries.length;
    const { link } = ingest(s, { from: { name: 'X', email: 'x@unknown.io' }, to: [], subject: 'Out of office', body: "I'm currently out of office." }, 'inbound');
    expect(link?.cls).toBe('review');
    expect(s.enquiries).toHaveLength(n);
  });

  it('seed already has enquiries with multiple threads', () => {
    const s = seed();
    expect(['e2', 'e4', 'e7'].map((id) => threadsOf(s, id).length)).toEqual([2, 2, 2]);
  });
});

describe('identity, artist and brand resolution', () => {
  const run = (id: string) => {
    const s = seed();
    const sc = SCENARIOS.find((x) => x.id === id)!;
    const n = s.enquiries.length;
    const r = ingest(s, sc.build(s), 'inbound');
    return { s, link: r.link!, n };
  };

  it('artist from the inbox the mail was sent to', () => {
    const { link, s } = run('artist-inbox');
    expect(link.resolved?.artistId).toBe('prateek');
    expect(link.resolved?.artistVia).toMatch(/^inbox/);
    expect(s.enquiries.find((e) => e.originLinkId === link.id)?.artistId).toBe('prateek');
  });

  it('artist from a handle or a song title', () => {
    expect(run('instagram-handle').link.resolved?.artistVia).toMatch(/^handle/);
    expect(run('song-reference').link.resolved?.artistVia).toMatch(/^song/);
  });

  it('two artists in a new deal: no guess, a person picks', () => {
    const { link, s } = run('multi-artist-new-deal');
    const enq = s.enquiries.find((e) => e.originLinkId === link.id)!;
    expect(enq.artistId).toBeNull();
    expect(enq.artistOptions?.sort()).toEqual(['anuv', 'ritviz']);
    expect(enq.tags).toContain('Needs artist');
  });

  it('personal email with a different name is recognised by phone and never becomes a new enquiry', () => {
    const { link, s, n } = run('personal-email-name-variant');
    expect(link.cls).toBe('review');
    expect(link.candidates[0]?.enquiryId).toBe('e1');
    expect(link.guardrails.some((g) => g.id === 'known_contact')).toBe(true);
    expect(link.resolved?.identity).toMatch(/phone matches Himanshu/);
    expect(s.enquiries).toHaveLength(n);
  });

  it('teammate on Gmail is internal, and the forwarded sender is scored', () => {
    const { link } = run('teammate-personal-gmail');
    expect(link.extracted.forwardedBy?.email).toBe('megha.rao.92@gmail.com');
    expect(link.extracted.sender.email).toBe('himanshu@nikeindia.com');
    expect(link.guardrails.find((g) => g.id === 'forwarded')?.label).toBe('Forwarded by teammate');
  });

  it('lookalike domain asking for bank changes: blocked, never auto-linked, no enquiry created', () => {
    const { link, s, n } = run('lookalike-domain');
    expect(link.cls).toBe('review');
    expect(link.extracted.lookalike).toBe('nikeindia.com');
    expect(link.guardrails.find((g) => g.id === 'lookalike_domain')?.severity).toBe('block');
    expect(link.guardrails.some((g) => g.id === 'payment_change')).toBe(true);
    expect(s.enquiries).toHaveLength(n);
  });
});

describe('personal addresses on both sides (no company domain anywhere)', () => {
  const run = (id: string) => {
    const s = seed();
    const n = s.enquiries.length;
    const { link } = ingest(s, SCENARIOS.find((x) => x.id === id)!.build(s), 'inbound');
    return { s, link: link!, n };
  };

  it('gmail.com is never treated as a shared company domain', () => {
    const { link } = run('personal-both-different-event');
    const e10 = link.candidates.find((c) => c.enquiryId === 'e10');
    expect(e10?.features.find((f) => f.key === 'domain')?.value ?? 0).toBe(0);
  });

  it('same person from another personal address → review on the original booking, not a new enquiry', () => {
    const { link, s, n } = run('personal-both-same-person');
    expect(link.cls).toBe('review');
    expect(link.candidates[0]?.enquiryId).toBe('e10');
    expect(s.enquiries).toHaveLength(n);
  });

  it('only artist + same event date → same booking, never a duplicate', () => {
    const { link, s, n } = run('personal-both-planner-date-only');
    expect(link.cls).toBe('review');
    expect(link.candidates[0]?.enquiryId).toBe('e10');
    expect(link.guardrails.find((g) => g.id === 'no_duplicate')?.detail).toMatch(/same event date/);
    expect(s.enquiries).toHaveLength(n);
  });

  it('a different wedding with the same artist stays separate', () => {
    const { link, s, n } = run('personal-both-different-event');
    expect(link.cls).toBe('new_enquiry');
    expect(s.enquiries).toHaveLength(n + 1);
  });
});

describe('follow-ups that point back at an earlier email', () => {
  const run = (id: string) => {
    const s = seed();
    const n = s.enquiries.length;
    const { link } = ingest(s, SCENARIOS.find((x) => x.id === id)!.build(s), 'inbound');
    return { s, link: link!, n };
  };
  for (const [id, target] of [
    ['followup-email-date', 'e10'],
    ['followup-numeric-date', 'e7'],
    ['followup-subject-reference', 'e10'],
    ['followup-ref-code', 'e2'],
  ] as const) {
    it(`${id} → joins ${target}, never a new enquiry`, () => {
      const { link, s, n } = run(id);
      expect(['review', 'auto_link']).toContain(link.cls);
      expect(link.cls === 'auto_link' ? link.enquiryId : link.candidates[0]?.enquiryId).toBe(target);
      expect(s.enquiries).toHaveLength(n);
    });
  }
  it('"following up" with nothing matching → new enquiry, with a warning', () => {
    const { link, s, n } = run('followup-nothing-matches');
    expect(link.cls).toBe('new_enquiry');
    expect(link.guardrails.some((g) => g.id === 'follow_up_unmatched')).toBe(true);
    expect(s.enquiries).toHaveLength(n + 1);
  });
  it('an event date is not mistaken for an earlier email date', () => {
    const { link } = run('personal-both-planner'); // "set on 14th February" is an event, not "my mail of 14th February"
    expect(link.extracted.mailDateRefs ?? []).toEqual([]);
  });
});

describe('floor check', () => {
  it("quoting the brand's own offer is not 'below floor'; proposing a lower amount is", () => {
    const s = seed();
    const enq = s.enquiries.find((e) => e.id === 'e1')!;
    const d = makeDraft(s, enq);
    const quote = "We can't do ₹1,77,000, but we can close at ₹1,90,000.";
    expect(draftGuardrails(s, enq, { ...d, body: quote, generated: quote }, quote).some((g) => g.id === 'below_floor')).toBe(false);
    const low = 'We can do ₹1,60,000.';
    expect(draftGuardrails(s, enq, { ...d, body: low, generated: low }, low).find((g) => g.id === 'below_floor')?.severity).toBe('block');
  });
});

describe('citation check', () => {
  it('flags a citation that points at the wrong email and finds the right one', () => {
    const s = seed();
    const enq = s.enquiries.find((e) => e.id === 'e1')!;
    // E1 = Nike's opening ₹1,50,000; E2 = our rate card ₹2,30,000 and ₹2,07,000
    expect(checkCitation(s, enq, { claim: 'rate card ₹2,30,000', email: 'E2' }).ok).toBe(true);
    expect(checkCitation(s, enq, { claim: 'rate card ₹2,30,000', email: 'E1' })).toEqual({ ok: false, actual: 'E2' });
    expect(checkCitation(s, enq, { claim: 'offer of ₹9,99,999', email: 'E1' }).unsupported).toBe(true);
  });
});
