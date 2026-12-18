import { useSyncExternalStore } from 'react';
import type { DraftMode, EnquiryStatus, InboundInput, LinkDecision, State } from './types';
import { getState, replaceState, update } from './store';
import { emptyInbox } from './engine/simulate';
import { emailStream } from './data/stream';
import { draftInput, grounding, modeFor } from './engine/assist';
import { judgeInput } from './llm/inputs';
import { llmDraft, llmJudge, llmStatus } from './lib/llm';
import { inr } from './lib/format';
import { ingest, resolveLink, type Resolution } from './engine/ingest';
import { makeDraft } from './engine/assist';
import { toast } from './lib/toast';

/** Mock mail server: deliver an external email into the platform. */
export const deliverInbound = (input: InboundInput) =>
  update((s) => {
    const r = ingest(s, input, 'inbound');
    return { emailId: r.email.id, link: r.link };
  });

export const resolve = (linkId: string, r: Resolution) => update((s) => resolveLink(s, linkId, r));

// ---- LLM calls in flight (so the UI can show progress and we never send the same request twice) ----
const busy = new Set<string>();
const busySubs = new Set<() => void>();
let busyVersion = 0;
const setBusy = (k: string, on: boolean) => {
  if (on) busy.add(k);
  else busy.delete(k);
  busyVersion++;
  busySubs.forEach((f) => f());
};
export function useBusy(key: string) {
  useSyncExternalStore(
    (cb) => {
      busySubs.add(cb);
      return () => {
        busySubs.delete(cb);
      };
    },
    () => busyVersion,
  );
  return busy.has(key);
}

/**
 * Gemini writes the summary and the draft reply from the whole conversation. If Gemini is unavailable, the rules
 * template is used and labelled. Either way the grounding checks run on the result before anyone can send it.
 */
export async function aiDraft(enquiryId: string, mode?: DraftMode) {
  const key = `draft:${enquiryId}`;
  if (busy.has(key)) return;
  const s0 = getState();
  const e0 = s0.enquiries.find((x) => x.id === enquiryId);
  if (!e0) return;
  const base = makeDraft(s0, e0, mode ?? modeFor(e0));
  setBusy(key, true);
  try {
    const st = await llmStatus();
    if (!st.enabled) throw new Error('No LLM configured (GEMINI_API_KEY or XAI_API_KEY in .env.local)');
    const r = await llmDraft(draftInput(s0, e0, base));
    update((s) => {
      const e = s.enquiries.find((x) => x.id === enquiryId);
      if (!e) return;
      e.draft = { ...base, body: r.draft.trim(), generated: r.draft.trim(), source: 'llm', model: r.model, provider: r.provider };
      const g = grounding(s, e, e.draft, `${r.summary}\n${r.reason}`);
      e.aiSummary = {
        summary: r.summary,
        reason: r.reason,
        citations: r.citations ?? [],
        model: r.model,
        provider: r.provider,
        basisEmailId: base.basisEmailId,
        createdAt: new Date().toISOString(),
        ungrounded: [...g.ungroundedAmounts.map(inr), ...g.ungroundedDates],
      };
    });
  } catch (err) {
    update((s) => {
      const e = s.enquiries.find((x) => x.id === enquiryId);
      if (e) e.draft = { ...base, source: 'template', error: (err as Error).message };
    });
  } finally {
    setBusy(key, false);
  }
}

export const regenerateDraft = (enquiryId: string) => aiDraft(enquiryId);

/** Gemini's second opinion on where an email belongs. Advisory: it never links anything itself. */
export async function aiJudge(linkId: string) {
  const key = `judge:${linkId}`;
  if (busy.has(key)) return;
  const s0 = getState();
  const link = s0.links.find((l) => l.id === linkId);
  const email = link && s0.emails.find((e) => e.id === link.emailId);
  if (!link || !email) return;
  setBusy(key, true);
  try {
    const r = await llmJudge(judgeInput(s0, email, link));
    update((s) => {
      const l = s.links.find((x) => x.id === linkId);
      if (l)
        l.ai = {
          verdict: r.verdict,
          enquiryId: r.enquiry_id && l.candidates.some((c) => c.enquiryId === r.enquiry_id) ? r.enquiry_id : null,
          confidence: r.confidence,
          reasons: r.reasons ?? [],
          redFlags: r.red_flags ?? [],
          model: r.model,
          provider: r.provider,
          at: new Date().toISOString(),
        };
    });
  } catch (err) {
    update((s) => {
      const l = s.links.find((x) => x.id === linkId);
      if (l) l.ai = { verdict: 'unsure', enquiryId: null, confidence: 'low', reasons: [], redFlags: [], model: '', at: new Date().toISOString(), error: (err as Error).message };
    });
  } finally {
    setBusy(key, false);
  }
}

export const editDraft = (enquiryId: string, body: string) =>
  update((s) => {
    const e = s.enquiries.find((x) => x.id === enquiryId);
    if (e?.draft) e.draft.body = body;
  });

export const discardDraft = (enquiryId: string) =>
  update((s) => {
    const e = s.enquiries.find((x) => x.id === enquiryId);
    if (e?.draft) e.draft.body = '';
  });

/** Human-approved send. It goes out through the mock mail server, never a real SMTP server. */
export function sendDraft(enquiryId: string) {
  update((s) => {
    const e = s.enquiries.find((x) => x.id === enquiryId);
    const d = e?.draft;
    if (!e || !d || !d.body.trim()) return;
    const parent = s.emails.find((m) => m.id === d.replyToEmailId);
    ingest(s, { from: s.settings.me, to: [d.to], subject: d.subject, body: d.body, inReplyTo: parent?.messageId }, 'outbound', { viaPlatform: true });
    delete e.draft;
  });
  toast('Sent through the mock mail server');
}

export function setStatus(enquiryId: string, status: EnquiryStatus) {
  update((s) => {
    const e = s.enquiries.find((x) => x.id === enquiryId);
    if (!e) return;
    e.status = status;
  });
  if (status === 'accepted' || status === 'rejected') void aiDraft(enquiryId, status === 'accepted' ? 'accept' : 'decline');
  toast(status === 'accepted' ? 'Deal marked accepted. Review the confirmation draft.' : status === 'rejected' ? 'Deal rejected. Review the decline draft.' : `Status: ${status}`);
}

export function remindLater(enquiryId: string, days = 2) {
  update((s) => {
    const e = s.enquiries.find((x) => x.id === enquiryId);
    if (e) e.remindAt = new Date(Date.now() + days * 86_400_000).toISOString();
  });
  toast(`Reminder set for ${days} days from now`);
}

export const setNotes = (enquiryId: string, notes: string) =>
  update((s) => {
    const e = s.enquiries.find((x) => x.id === enquiryId);
    if (e) e.notes = notes;
  });

/** A person assigns the artist on an enquiry the system could not (none named, or several). */
export function setArtist(enquiryId: string, artistId: string) {
  update((s) => {
    const e = s.enquiries.find((x) => x.id === enquiryId);
    const a = s.artists.find((x) => x.id === artistId);
    if (!e || !a) return;
    e.artistId = a.id;
    const short = s.brands.find((b) => b.id === e.brandId)?.short ?? e.brandName;
    e.title = `Collaboration Interest ${short} X ${a.name}`;
    e.tags = e.tags.filter((t) => t !== 'Needs artist' && t !== 'Multiple artists');
    delete e.artistOptions;
    delete e.draft;
  });
  toast('Artist assigned');
}

/** Where the AI would file a pending email: an enquiry id, or null for "its own new enquiry". */
export function suggestedTarget(s: State, l: LinkDecision): string | null {
  const exists = (id?: string | null) => !!id && s.enquiries.some((e) => e.id === id);
  if (l.cls === 'auto_link' && exists(l.enquiryId)) return l.enquiryId;
  if (l.cls === 'new_enquiry' || l.cls === 'not_enquiry') return null;
  // Review items: Gemini's second opinion when there is one, else the best-scoring enquiry.
  if (l.ai && !l.ai.error && l.ai.verdict !== 'unsure') return l.ai.verdict === 'same_conversation' && exists(l.ai.enquiryId) ? l.ai.enquiryId : null;
  const top = l.candidates[0]?.enquiryId;
  return exists(top) ? top! : null;
}

/**
 * Bulk review: files every pending email where the AI suggests, as if a person had clicked each one.
 * Security-blocked items (lookalike domain, bank-detail change) stay in the queue for a person.
 */
export function acceptAllSuggestions() {
  const out = update((s) => {
    let linked = 0, created = 0, held = 0, notEnquiry = 0;
    for (const l of s.links.filter((x) => x.status === 'pending' && x.cls !== 'header_match')) {
      if (l.guardrails.some((g) => g.severity === 'block')) {
        held++;
        continue;
      }
      if (l.cls === 'not_enquiry') {
        resolveLink(s, l.id, { type: 'ignore' });
        notEnquiry++;
        continue;
      }
      const target = suggestedTarget(s, l);
      resolveLink(s, l.id, target ? { type: 'link', enquiryId: target } : { type: 'new' });
      if (target) linked++;
      else created++;
    }
    return { linked, created, held, notEnquiry };
  });
  toast(
    `Filed ${out.linked + out.created}: ${out.linked} into existing enquiries, ${out.created} as new enquiries` +
      (out.notEnquiry ? ` · ${out.notEnquiry} fan mail / greetings set aside` : '') +
      (out.held ? ` · ${out.held} held for security review` : ''),
  );
  return out;
}

/**
 * Deletes every enquiry, thread, email (incoming and sent) and link decision, so the inbox starts empty.
 * Artists, brands and settings (team, domains, thresholds) are kept. Settings → Reset demo data brings the demo back.
 */
export function clearAllMail() {
  update((s) => {
    s.enquiries = [];
    s.threads = [];
    s.emails = [];
    s.links = [];
  });
  toast('All mail and enquiries cleared');
}

/**
 * Start from an EMPTY inbox and replay a realistic stream of 29 emails (first emails, replies, new threads, fan mail,
 * personal addresses, follow-ups, phishing, spam), so you can watch the enquiries form. Review items are left for you.
 */
export async function replayStream(onProgress?: (done: number, total: number) => void) {
  const base = Date.now();
  replaceState(emptyInbox(base));
  const items = emailStream(base);
  const msgId = new Map<string, string>();
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    update((s) => {
      const r = ingest(
        s,
        {
          from: it.from,
          to: it.to ?? [s.settings.me],
          cc: it.cc,
          subject: it.subject,
          body: it.body,
          inReplyTo: it.replyTo ? msgId.get(it.replyTo) : undefined,
          date: new Date(base - it.ago * 86_400_000).toISOString(),
        },
        it.dir === 'in' ? 'inbound' : 'outbound',
        { viaPlatform: it.dir === 'out' },
      );
      msgId.set(it.id, r.email.messageId);
    });
    onProgress?.(i + 1, items.length);
    await new Promise((res) => setTimeout(res, 60));
  }
  toast(`Replayed ${items.length} emails from an empty inbox`);
}
