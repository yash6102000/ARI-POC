import type { LinkClass, State } from '../types';
import { seed } from '../data/seed';
import { emailStream, type StreamItem } from '../data/stream';
import { ingest, resolveLink } from './ingest';

/** A registry-only state: artists, brands, settings, and NO enquiries or mail. */
export function emptyInbox(base: number): State {
  const s = seed(base);
  s.enquiries = [];
  s.threads = [];
  s.emails = [];
  s.links = [];
  return s;
}

const NOT_ENQUIRY = new Set(['phish', 'spam', 'fan']);

export interface StepResult {
  item: StreamItem;
  cls: LinkClass | 'outbound' | 'appended';
  /** Where the system put it (attached), or what it suggested (review). */
  placedIn: string | null;
  attached: boolean;
  /** Graded against the hidden truth. */
  verdict: 'correct' | 'suggested-correct' | 'wrong-attach' | 'wrong-suggestion' | 'duplicate' | 'held';
  human?: 'confirmed' | 'corrected';
  linkId?: string;
}

export interface SimReport {
  mode: 'end' | 'live';
  steps: StepResult[];
  enquiries: { id: string; title: string; truths: string[]; emails: number; threads: number }[];
  wrongAttach: number;
  duplicates: number;
  autoCorrect: number;
  reviewItems: number;
  humanConfirms: number;
  humanCorrections: number;
  conversations: number;
  perfect: boolean;
}

/**
 * Replays the stream from an empty inbox and grades every placement against the truth.
 * mode 'end': nobody reviews until the end (what the system does alone).
 * mode 'live': a person clears the review queue after each email (realistic). They accept the system's suggestion
 *   when it is right and correct it when it isn't. Both are counted.
 */
export function simulate(mode: 'end' | 'live', base = Date.parse('2026-12-11T09:00:00Z')): SimReport {
  const s = emptyInbox(base);
  const items = emailStream(base);
  const msgId = new Map<string, string>();
  const emailTruth = new Map<string, string>();
  const steps: StepResult[] = [];

  // Which enquiry currently "owns" a truth conversation: the one holding most of its emails.
  const ownerOf = (truth: string, excludeThread?: string): string | null => {
    const tally = new Map<string, number>();
    for (const t of s.threads) {
      if (!t.enquiryId || t.id === excludeThread) continue;
      for (const e of s.emails) if (e.mailThreadId === t.id && emailTruth.get(e.id) === truth) tally.set(t.enquiryId, (tally.get(t.enquiryId) ?? 0) + 1);
    }
    return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  const truthOf = (enquiryId: string | null | undefined): string | null => {
    if (!enquiryId) return null;
    const tally = new Map<string, number>();
    for (const t of s.threads.filter((x) => x.enquiryId === enquiryId))
      for (const e of s.emails) if (e.mailThreadId === t.id) tally.set(emailTruth.get(e.id) ?? '?', (tally.get(emailTruth.get(e.id) ?? '?') ?? 0) + 1);
    return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };

  // The person reviewing: right suggestion → confirm; wrong → move to the true enquiry, start it new, or ignore.
  const review = (linkId: string, truth: string): 'confirmed' | 'corrected' => {
    const link = s.links.find((l) => l.id === linkId)!;
    // Which enquiry already holds this conversation, ignoring the email's own (new) thread.
    const owner = NOT_ENQUIRY.has(truth) ? null : ownerOf(truth, link.mailThreadId);
    const suggested = link.cls === 'new_enquiry' ? 'NEW' : link.cls === 'not_enquiry' ? 'IGNORE' : link.cls === 'auto_link' ? link.enquiryId : link.candidates[0]?.enquiryId;
    if (NOT_ENQUIRY.has(truth)) {
      // Phishing / spam: a person marks it "not an enquiry". Holding it back was right, so that's a confirm unless
      // the system had attached it or proposed an existing enquiry as the home.
      resolveLink(s, linkId, { type: 'ignore' });
      return link.cls === 'new_enquiry' || link.cls === 'not_enquiry' || link.guardrails.some((g) => g.severity === 'block' || g.id === 'low_signal') ? 'confirmed' : 'corrected';
    }
    // The enquiry this email itself created already holds later emails: confirming "new" is the same thing.
    if (owner && s.enquiries.find((e) => e.id === owner)?.originLinkId === linkId) {
      resolveLink(s, linkId, { type: 'new' });
      return suggested === 'NEW' ? 'confirmed' : 'corrected';
    }
    if (owner) {
      resolveLink(s, linkId, { type: 'link', enquiryId: owner });
      return suggested === owner ? 'confirmed' : 'corrected';
    }
    resolveLink(s, linkId, { type: 'new' });
    return suggested === 'NEW' ? 'confirmed' : 'corrected';
  };

  for (const it of items) {
    const truthHadOwner = !NOT_ENQUIRY.has(it.truth) && ownerOf(it.truth) !== null;
    const input = { from: it.from, to: it.to ?? [{ name: 'Abhishek Oswal', email: 'abhishek@oml.in' }], cc: it.cc, subject: it.subject, body: it.body, inReplyTo: it.replyTo ? msgId.get(it.replyTo) : undefined, date: new Date(base - it.ago * 86_400_000).toISOString() };
    const r = ingest(s, input, it.dir === 'in' ? 'inbound' : 'outbound', { viaPlatform: it.dir === 'out' });
    msgId.set(it.id, r.email.messageId);
    emailTruth.set(r.email.id, it.truth);
    const link = r.link;
    const thread = s.threads.find((t) => t.id === r.email.mailThreadId)!;

    let step: StepResult;
    if (!link) {
      step = { item: it, cls: it.dir === 'out' ? 'outbound' : 'appended', placedIn: thread.enquiryId, attached: !!thread.enquiryId, verdict: truthOf(thread.enquiryId) === it.truth ? 'correct' : 'wrong-attach' };
    } else {
      const attached = link.cls !== 'review' && link.cls !== 'not_enquiry';
      const placed = link.cls === 'review' ? (link.candidates[0]?.enquiryId ?? null) : link.cls === 'not_enquiry' ? null : link.enquiryId;
      let verdict: StepResult['verdict'];
      if (NOT_ENQUIRY.has(it.truth)) verdict = link.cls === 'auto_link' || link.cls === 'header_match' ? 'wrong-attach' : 'held';
      else if (link.cls === 'not_enquiry') verdict = 'wrong-suggestion'; // a real enquiry set aside as fan mail
      else if (link.cls === 'new_enquiry') verdict = truthHadOwner ? 'duplicate' : 'correct';
      else {
        const ok = truthOf(placed) === it.truth || ownerOf(it.truth) === placed;
        verdict = attached ? (ok ? 'correct' : 'wrong-attach') : ok ? 'suggested-correct' : 'wrong-suggestion';
      }
      step = { item: it, cls: link.cls, placedIn: placed, attached, verdict, linkId: link.id };
      if (mode === 'live' && link.status === 'pending') step.human = review(link.id, it.truth);
    }
    steps.push(step);
  }

  if (mode === 'end') {
    for (const st of steps) {
      const link = st.linkId ? s.links.find((l) => l.id === st.linkId) : undefined;
      if (link && link.status === 'pending') st.human = review(link.id, st.item.truth);
    }
  }

  const enquiries = s.enquiries.map((e) => {
    const ths = s.threads.filter((t) => t.enquiryId === e.id);
    const ems = s.emails.filter((m) => ths.some((t) => t.id === m.mailThreadId));
    return { id: e.id, title: e.title, truths: [...new Set(ems.map((m) => emailTruth.get(m.id)!))], emails: ems.length, threads: ths.length };
  });
  const realTruths = new Set(items.map((i) => i.truth).filter((t) => !NOT_ENQUIRY.has(t)));
  const perfect =
    enquiries.length === realTruths.size && enquiries.every((e) => e.truths.length === 1 && realTruths.has(e.truths[0]!)) && new Set(enquiries.map((e) => e.truths[0])).size === realTruths.size;

  return {
    mode,
    steps,
    enquiries,
    wrongAttach: steps.filter((x) => x.verdict === 'wrong-attach').length,
    duplicates: steps.filter((x) => x.verdict === 'duplicate').length,
    autoCorrect: steps.filter((x) => x.attached && x.verdict === 'correct').length,
    reviewItems: steps.filter((x) => x.human).length,
    humanConfirms: steps.filter((x) => x.human === 'confirmed').length,
    humanCorrections: steps.filter((x) => x.human === 'corrected').length,
    conversations: realTruths.size,
    perfect,
  };
}
