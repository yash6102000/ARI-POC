import { describe, expect, it } from 'vitest';
import { seed } from '../data/seed';
import { ingest, resolveLink } from './ingest';
import { SCENARIOS } from './scenarios';
import { draftBasis, draftGuardrails, makeDraft, contextPacket } from './assist';
import { threadsOf } from './select';

const sc = (id: string) => SCENARIOS.find((s) => s.id === id)!;

describe('ingest + human resolution', () => {
  it('auto-links a new thread provisionally, and blocks replies until confirmed', () => {
    const s = seed();
    const { link } = ingest(s, sc('new-thread-same-sender').build(s), 'inbound');
    expect(link?.cls).toBe('auto_link');
    expect(threadsOf(s, 'e1')).toHaveLength(2);
    const enq = s.enquiries.find((e) => e.id === 'e1')!;
    expect(draftBasis(s, enq)).toBeTruthy();
    const d = makeDraft(s, enq);
    expect(draftGuardrails(s, enq, d, d.body).some((g) => g.id === 'unconfirmed_link')).toBe(true);
    expect(contextPacket(s, enq)).toContain('THREAD 2/2');
    enq.draft = { ...d, body: 'edited by a human' };
    resolveLink(s, link!.id, { type: 'link', enquiryId: 'e1' });
    expect(s.links.find((l) => l.id === link!.id)!.status).toBe('confirmed');
    expect(s.enquiries.find((e) => e.id === 'e1')!.draft?.body).toBe('edited by a human');
    expect(draftGuardrails(s, enq, d, d.body).some((g) => g.severity === 'block')).toBe(false);
  });

  it('review items stay detached until a human links them; offers then move over', () => {
    const s = seed();
    const { link } = ingest(s, sc('colleague-same-domain').build(s), 'inbound');
    expect(link?.cls).toBe('review');
    expect(threadsOf(s, 'e1')).toHaveLength(1);
    const before = s.enquiries.find((e) => e.id === 'e1')!.offers.length;
    resolveLink(s, link!.id, { type: 'link', enquiryId: 'e1' });
    expect(threadsOf(s, 'e1')).toHaveLength(2);
    // Riya restates ₹1,77,000: not a new offer
    expect(s.enquiries.find((e) => e.id === 'e1')!.offers.length).toBe(before);
  });

  it('overriding an AI-created enquiry removes it and records the override', () => {
    const s = seed();
    const n = s.enquiries.length;
    const { link } = ingest(s, sc('same-domain-other-artist').build(s), 'inbound');
    expect(link?.cls).toBe('new_enquiry');
    expect(s.enquiries).toHaveLength(n + 1);
    resolveLink(s, link!.id, { type: 'link', enquiryId: 'e5' });
    expect(s.enquiries).toHaveLength(n);
    expect(s.links.find((l) => l.id === link!.id)!.status).toBe('overridden');
  });

  it('long thread (10 emails) → new thread without the artist name: links, compresses context, drafts a confirmation', () => {
    const s = seed();
    expect(threadsOf(s, 'e9')).toHaveLength(1);
    const { link } = ingest(s, sc('long-new-thread-no-artist').build(s), 'inbound');
    expect(link?.cls).toBe('auto_link');
    expect(link?.enquiryId).toBe('e9');
    expect(link?.guardrails.some((g) => g.id === 'sole_conversation')).toBe(true);
    expect(threadsOf(s, 'e9')).toHaveLength(2);

    const enq = s.enquiries.find((e) => e.id === 'e9')!;
    const ctx = contextPacket(s, enq);
    expect(ctx).toContain('THREAD 1/2');
    expect(ctx).toContain('6 earlier emails, one line each');
    expect(ctx).toContain('THREAD 2/2');
    expect(ctx).toContain('DIGEST: 10 emails');

    // ₹4,20,000 from the brand now matches our last counter → draft confirms instead of countering
    expect(enq.offers.at(-1)).toMatchObject({ by: 'brand', amount: 420000 });
    resolveLink(s, link!.id, { type: 'link', enquiryId: 'e9' });
    const d = makeDraft(s, enq);
    expect(d.body).toMatch(/confirming ₹4,20,000/);
    expect(d.body).toMatch(/keeping it together with our earlier conversation/);
    expect(d.body).toMatch(/moodboard/i);
    expect(draftGuardrails(s, enq, d, d.body).some((g) => g.severity === 'block')).toBe(false);
  });

  it('header replies attach directly and record a new brand offer', () => {
    const s = seed();
    const { link } = ingest(s, sc('same-thread').build(s), 'inbound');
    expect(link?.cls).toBe('header_match');
    const enq = s.enquiries.find((e) => e.id === 'e1')!;
    expect(enq.offers.at(-1)!.amount).toBe(185000);
  });
});
