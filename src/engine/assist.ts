import type { Draft, DraftMode, Enquiry, GuardrailHit, Offer, State } from '../types';
import { firstName, inr, lakh, longDate, pct } from '../lib/format';
import { artistOf, byDate, emailsOfEnquiry, emailsOfThread, packageLabel, participants, rateTotal, threadsOf } from './select';
import { datesIn, mentions, normSubject, parseAmounts, splitQuoted } from './text';

const round5k = (n: number) => Math.round(n / 5000) * 5000;

export interface NegotiationRow {
  offer: Offer;
  note: string;
  tone: 'neg' | 'pos';
}

export function negotiationRows(s: State, enq: Enquiry): NegotiationRow[] {
  const rate = rateTotal(artistOf(s, enq), enq.package);
  const offers = [...enq.offers].sort(byDate);
  return offers
    .map((o, i) => {
      if (o.by === 'brand') {
        const prevArtist = offers.slice(0, i).reverse().find((p) => p.by === 'artist');
        const ref = prevArtist?.amount ?? rate;
        const d = o.amount - ref;
        return {
          offer: o,
          note: !ref
            ? 'Opening offer'
            : d === 0
              ? `Matches your ${prevArtist ? 'last offer' : 'pitch rate'}`
              : `${d < 0 ? '−' : '+'}${inr(Math.abs(d))} vs your ${prevArtist ? 'last offer' : 'pitch rate'}`,
          tone: (d < 0 ? 'neg' : 'pos') as 'neg' | 'pos',
        };
      }
      const disc = rate ? Math.round((1 - o.amount / rate) * 100) : 0;
      return { offer: o, note: disc > 0 ? `${disc}% discount from rate card` : 'At rate card', tone: 'pos' as const };
    })
    .reverse();
}

export interface Assessment {
  rate: number;
  floor: number;
  lastBrand?: Offer;
  lastArtist?: Offer;
  yourMove: boolean;
  counter?: number;
  summary: string;
  reasons: string[];
}

export function assess(s: State, enq: Enquiry): Assessment {
  const artist = artistOf(s, enq);
  const rate = rateTotal(artist, enq.package);
  const floor = artist?.floor ?? 0;
  const offers = [...enq.offers].sort(byDate);
  const lastBrand = offers.filter((o) => o.by === 'brand').at(-1);
  const lastArtist = offers.filter((o) => o.by === 'artist').at(-1);
  const last = offers.at(-1);
  const open = enq.status === 'new' || enq.status === 'negotiation';
  const yourMove = open && last?.by === 'brand';
  const brand = s.brands.find((b) => b.id === enq.brandId);
  const brandShort = brand?.short ?? enq.brandName;

  let counter: number | undefined;
  if (lastBrand && lastArtist) counter = Math.max(floor, round5k((lastBrand.amount + lastArtist.amount) / 2));
  else if (lastBrand) counter = Math.max(floor, round5k(rate * 0.9), lastBrand.amount);

  const parts: string[] = [];
  const comps = s.enquiries.filter((e) => e.id !== enq.id && e.brandId && e.brandId === enq.brandId && e.status === 'accepted');
  for (const c of comps.slice(0, 1)) {
    const closed = [...c.offers].sort(byDate).at(-1);
    if (closed) parts.push(`A recent ${brandShort} deal (${artistOf(s, c)?.name}) closed at ${lakh(closed.amount)}, so the budget exists.`);
  }
  if (lastBrand) {
    const metAsk = !!lastArtist && lastArtist.date < lastBrand.date && lastBrand.amount >= lastArtist.amount;
    const line = `${brandShort}'s last offer to you is ${inr(lastBrand.amount)}`;
    const gaps: string[] = [];
    if (metAsk) gaps.push('which matches your last counter');
    else if (lastArtist && lastArtist.date < lastBrand.date) gaps.push(`${inr(lastArtist.amount - lastBrand.amount)} below your last counter`);
    if (rate && rate > lastBrand.amount) gaps.push(`${inr(rate - lastBrand.amount)} below rate card`);
    parts.push(`${line}${gaps.length ? ' — ' + gaps.join(' and ') : ''}.`);
    if (metAsk && yourMove) parts.push(`They've agreed to your number, so confirm it and move to paperwork.`);
    else if (counter && yourMove) {
      if (lastBrand.amount >= floor && lastArtist && (lastArtist.amount - lastBrand.amount) / lastArtist.amount <= 0.08)
        parts.push(`It's within 8% of your counter and above your floor (${inr(floor)}), so accepting is reasonable.`);
      else parts.push(`Splitting the gap at ${inr(counter)} shows movement while keeping the scope intact and staying above your floor of ${inr(floor)}.`);
    }
  } else parts.push('No commercial offer on the table yet.');

  // Reasons the item needs attention: where the context came from.
  const reasons: string[] = [];
  if (yourMove) reasons.push(`${brandShort} moved last, so it's your move.`);
  const threads = threadsOf(s, enq.id);
  if (threads.length > 1) {
    const linked = threads.slice(1);
    const pending = linked.filter((t) => s.links.find((l) => l.id === t.linkId)?.status === 'pending');
    reasons.push(
      `The conversation spans ${threads.length} email threads; ${linked.length} ${linked.length === 1 ? 'was' : 'were'} linked from ${linked.length === 1 ? 'a new thread' : 'new threads'}${pending.length ? ` (${pending.length} awaiting your confirmation)` : ''}. They are all included in this summary.`,
    );
  }
  const queued = s.links.filter((l) => l.status === 'pending' && l.cls === 'review' && l.candidates[0]?.enquiryId === enq.id);
  if (queued.length) reasons.push(`${queued.length} email${queued.length > 1 ? 's' : ''} in the review queue may belong here. They are not in context until you link them.`);
  if (!reasons.length) reasons.push(enq.status === 'accepted' ? 'Deal accepted.' : 'Waiting on the brand.');

  return { rate, floor, lastBrand, lastArtist, yourMove, counter, summary: parts.join(' '), reasons };
}

export function modeFor(enq: Enquiry): DraftMode {
  if (enq.status === 'accepted') return 'accept';
  if (enq.status === 'rejected') return 'decline';
  return enq.offers.length ? 'counter' : 'reply';
}

/** The email a draft should answer, or null when nothing needs a reply. */
export function draftBasis(s: State, enq: Enquiry): string | null {
  if (enq.status === 'archived') return null;
  const emails = emailsOfEnquiry(s, enq.id);
  const last = emails.at(-1);
  if (!last) return null;
  if (last.direction === 'inbound') return last.id;
  if (!last.sentViaPlatform && assess(s, enq).yourMove) return last.id;
  return null;
}

export function makeDraft(s: State, enq: Enquiry, mode: DraftMode = modeFor(enq)): Draft {
  const emails = emailsOfEnquiry(s, enq.id);
  const inbound = emails.filter((e) => e.direction === 'inbound');
  const replyTo = inbound.at(-1) ?? emails.at(-1)!;
  const artist = artistOf(s, enq);
  const a = assess(s, enq);
  const who = firstName(replyTo.from.name);
  const artistFirst = artist ? firstName(artist.name) : 'the artist';
  const me = s.settings.me;
  const threads = threadsOf(s, enq.id);
  const replyThread = threads.find((t) => t.id === replyTo.mailThreadId);
  const isNewThread = threads.length > 1 && replyThread && threads[0]!.id !== replyThread.id;
  const fresh = splitQuoted(replyTo.body).fresh;

  const lines: string[] = [`Hi ${who},`, ''];
  if (isNewThread)
    lines.push(`Thanks for this. I'm keeping it together with our earlier conversation on "${normSubject(threads[0]!.subject)}" so everything is in one place.`, '');
  else lines.push('Thanks for coming back on this.', '');

  // Only answer a topic when the brand actually asks about it (a question), not when it restates agreed terms.
  const asks = (re: RegExp) => fresh.split(/(?<=[.?!])\s+/).some((sentence) => re.test(sentence) && sentence.trim().endsWith('?'));
  if (asks(/usage|rights/i)) lines.push(`On usage rights: the quote covers 3 months of organic usage. Paid usage (e.g. 6 months) is +20% of the fee. Happy to share the clause.`, '');
  if (/vendor|onboarding|\bpan\b|gst|invoice/i.test(fresh)) lines.push(`I'll send our PAN, GST certificate and bank details over separately today.`, '');
  if (/moodboard/i.test(fresh)) lines.push(`On the moodboard: share it a week before the shoot and we'll come back with approval or notes within 48 hours.`, '');
  if (/dates?|shoot|window/i.test(fresh) && !/vendor/i.test(fresh)) lines.push(`Noted on the dates. I'll confirm ${artistFirst}'s availability for the new window by tomorrow.`, '');

  let counter: number | undefined;
  if (mode === 'accept') {
    const closed = a.lastBrand?.amount;
    lines.push(`Great news: we're happy to confirm ${artistFirst} for ${packageLabel(enq.package)}${closed ? ` at ${inr(closed)}` : ''}, ${enq.timeline}.`, `I'll share the contract and invoicing details next.`);
  } else if (mode === 'decline') {
    lines.push(`Thank you for thinking of ${artistFirst}. After going through it, we'll have to pass on this one, but we'd love to stay in touch for future campaigns.`);
  } else if (mode === 'counter' && a.yourMove && a.lastBrand && a.lastArtist && a.lastBrand.amount >= a.lastArtist.amount && a.lastArtist.date < a.lastBrand.date) {
    lines.push(`That works for us: confirming ${inr(a.lastBrand.amount)} for ${packageLabel(enq.package)}, on the terms we agreed. Send the PO across and we'll get the paperwork moving.`);
  } else if (mode === 'counter' && a.yourMove && a.counter) {
    counter = a.counter;
    lines.push(
      `I've discussed it with ${artistFirst}, who's keen on the campaign. For ${packageLabel(enq.package)} between ${enq.timeline}, we can close this at ${inr(a.counter)}. That keeps the full scope intact and meets you meaningfully on the gap.`,
    );
  } else {
    lines.push(`Let me check with ${artistFirst} and come back to you shortly.`);
  }
  lines.push('', 'Happy to jump on a quick call if that helps.', '', 'Best,', me.name, enq.agency);

  const body = lines.join('\n');
  return {
    basisEmailId: emails.at(-1)!.id,
    replyToEmailId: replyTo.id,
    mode,
    to: replyTo.from,
    subject: `Re: ${normSubject(replyTo.subject)}`,
    body,
    generated: body,
    counter,
    createdAt: new Date().toISOString(),
  };
}

/** Checks run on every draft before a human can send it. */
export function draftGuardrails(s: State, enq: Enquiry, draft: Draft, body: string): GuardrailHit[] {
  const hits: GuardrailHit[] = [];
  const artist = artistOf(s, enq);
  const amounts = parseAmounts(body);
  // Quoting the brand's own offer ("we can't do ₹1,77,000") is fine; proposing an amount below the floor is not.
  const brandOffers = new Set(enq.offers.filter((o) => o.by === 'brand').map((o) => o.amount));
  const belowFloor = artist && enq.status !== 'accepted' ? amounts.filter((x) => x < artist.floor && !brandOffers.has(x)) : [];
  if (belowFloor.length)
    hits.push({ id: 'below_floor', severity: 'block', label: 'Below floor', detail: `Proposes ${belowFloor.map(inr).join(', ')}, below ${artist!.name}'s floor of ${inr(artist!.floor)}` });
  const others = s.artists.filter((a) => a.id !== enq.artistId && [a.name, ...a.aliases].some((t) => mentions(body, t)));
  if (others.length) hits.push({ id: 'wrong_artist', severity: 'block', label: 'Other artist mentioned', detail: others.map((a) => a.name).join(', ') });
  const known = participants(s, enq).map((p) => p.email);
  if (!known.includes(draft.to.email.toLowerCase()))
    hits.push({ id: 'unknown_recipient', severity: 'warn', label: 'New recipient', detail: `${draft.to.email} hasn't been on this enquiry before` });
  const replyEmail = s.emails.find((e) => e.id === draft.replyToEmailId);
  const replyThread = replyEmail && s.threads.find((t) => t.id === replyEmail.mailThreadId);
  const link = replyThread?.linkId && s.links.find((l) => l.id === replyThread.linkId);
  if (link && link.status === 'pending')
    hits.push({ id: 'unconfirmed_link', severity: 'block', label: 'Unconfirmed thread link', detail: 'This reply goes into a thread the AI linked. Confirm the link first.' });
  // Groundedness: every figure and date in an AI draft must trace back to the enquiry's emails or computed terms.
  const g = grounding(s, enq, draft, body);
  const aiWritten = body === (draft.generated ?? body);
  if (g.ungroundedAmounts.length)
    hits.push({
      id: 'ungrounded_amount',
      severity: aiWritten ? 'block' : 'warn',
      label: 'Unsupported amount',
      detail: `${g.ungroundedAmounts.map(inr).join(', ')} doesn't appear in any email, offer, rate card or the computed counter${aiWritten ? '' : ' (edited by you)'}`,
    });
  if (g.ungroundedDates.length)
    hits.push({ id: 'ungrounded_date', severity: 'warn', label: 'Unsupported date', detail: `${g.ungroundedDates.join(', ')} isn't mentioned in the conversation` });
  if (/\{\{|\[(name|amount|tbd)\]/i.test(body)) hits.push({ id: 'placeholder', severity: 'block', label: 'Unfilled placeholder', detail: 'Draft contains a template placeholder' });
  hits.push({ id: 'human', severity: 'info', label: 'Human approval required', detail: 'Nothing is sent automatically' });
  return hits;
}


export interface Grounding {
  amounts: number[];
  ungroundedAmounts: number[];
  dates: string[];
  ungroundedDates: string[];
}

/** Checks a draft's figures and dates against everything the enquiry knows. */
export function grounding(s: State, enq: Enquiry, draft: Draft, body: string): Grounding {
  const emails = emailsOfEnquiry(s, enq.id);
  const corpus = [enq.timeline, ...emails.map((e) => e.body)].join('\n');
  const a = assess(s, enq);
  const allowed = new Set<number>([...enq.offers.map((o) => o.amount), ...parseAmounts(corpus), a.rate, a.floor, ...(draft.counter ? [draft.counter] : []), ...(a.counter ? [a.counter] : [])]);
  const amounts = parseAmounts(body);
  const knownDates = new Set(datesIn(corpus));
  const dates = datesIn(body);
  return {
    amounts,
    ungroundedAmounts: amounts.filter((x) => !allowed.has(x)),
    dates,
    ungroundedDates: dates.filter((d) => !knownDates.has(d)),
  };
}

export interface Source {
  claim: string;
  emailId?: string;
  who: string;
  when: string;
  thread: number;
}

/** Where each number in the summary came from. */
export function summarySources(s: State, enq: Enquiry): Source[] {
  const a = assess(s, enq);
  const threads = threadsOf(s, enq.id);
  const out: Source[] = [];
  const add = (claim: string, o?: Offer) => {
    if (!o?.emailId) return;
    const e = s.emails.find((x) => x.id === o.emailId);
    if (!e) return;
    out.push({ claim, emailId: e.id, who: e.from.name, when: longDate(e.date), thread: threads.findIndex((t) => t.id === e.mailThreadId) + 1 });
  };
  add(`${inr(a.lastBrand?.amount ?? 0)} brand offer`, a.lastBrand);
  add(`${inr(a.lastArtist?.amount ?? 0)} your counter`, a.lastArtist);
  return out;
}

const TOPICS: [string, RegExp][] = [
  ['usage rights', /usage/i],
  ['whitelisting', /whitelist/i],
  ['shoot / dates', /\bshoot|call sheet|\bhold\b/i],
  ['moodboard approval', /moodboard/i],
  ['contract', /contract/i],
  ['invoice / PO', /invoice|\bPO\b|purchase order|paperwork/],
  ['exclusivity', /exclusiv/i],
  ['finance approval', /finance/i],
];

export interface ThreadDigest {
  count: number;
  from: string;
  to: string;
  offers: Offer[];
  topics: string[];
  line: string;
}

/** A compact digest of one email thread: shown under its divider and used to compress long threads for the model. */
export function threadDigest(s: State, enq: Enquiry, threadId: string): ThreadDigest {
  const emails = emailsOfThread(s, threadId);
  const ids = new Set(emails.map((e) => e.id));
  const offers = [...enq.offers].filter((o) => o.emailId && ids.has(o.emailId)).sort(byDate);
  const text = emails.map((e) => splitQuoted(e.body).fresh).join('\n');
  const topics = TOPICS.filter(([, re]) => re.test(text)).map(([t]) => t);
  const d = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const from = emails[0] ? d(emails[0].date) : '';
  const to = emails.at(-1) ? d(emails.at(-1)!.date) : '';
  const parts = [`${emails.length} email${emails.length === 1 ? '' : 's'}`, from === to ? from : `${from} → ${to}`];
  if (offers.length) parts.push(`offers ${lakh(offers[0]!.amount)} → ${lakh(offers.at(-1)!.amount)} (${offers.length})`);
  if (topics.length) parts.push(topics.join(', '));
  return { count: emails.length, from, to, offers, topics, line: parts.join(' · ') };
}

/** Threads longer than this are compressed in the context packet: older emails become one line each. */
const VERBATIM_TAIL = 4;
const COMPRESS_OVER = 6;

/** E1, E2, … in conversation order, across threads: the labels the model cites. */
export function emailLabels(s: State, enq: Enquiry): Map<string, string> {
  const m = new Map<string, string>();
  threadsOf(s, enq.id).forEach((t) => emailsOfThread(s, t.id).forEach((e) => m.set(e.id, `E${m.size + 1}`)));
  return m;
}

/** Exactly what the model sees: every attached thread, in order, with provenance. */
export function contextPacket(s: State, enq: Enquiry): string {
  const artist = artistOf(s, enq);
  const a = assess(s, enq);
  const out: string[] = [];
  out.push(`# ENQUIRY ${enq.id} · ${enq.title}`);
  out.push(`status=${enq.status} · artist=${artist?.name ?? 'UNKNOWN'} · brand=${enq.brandName} · timeline=${enq.timeline}`);
  out.push(`package=${packageLabel(enq.package)} · rate_card=${inr(a.rate)} · floor=${inr(a.floor)}`);
  out.push(`offers=${[...enq.offers].sort(byDate).map((o) => `${o.by}:${inr(o.amount)}`).join(' → ') || 'none'}`);
  out.push('');
  const threads = threadsOf(s, enq.id);
  const label = emailLabels(s, enq);
  threads.forEach((t, i) => {
    const link = s.links.find((l) => l.id === t.linkId);
    const prov = !link
      ? 'original'
      : `linked via ${link.cls}${link.cls !== 'header_match' ? ` (${pct(link.confidence)})` : ''} · ${link.status}`;
    out.push(`=== THREAD ${i + 1}/${threads.length} · "${normSubject(t.subject)}" · ${prov} ===`);
    out.push(`DIGEST: ${threadDigest(s, enq, t.id).line}`);
    const emails = emailsOfThread(s, t.id);
    const compress = emails.length > COMPRESS_OVER;
    const older = compress ? emails.slice(0, -VERBATIM_TAIL) : [];
    const recent = compress ? emails.slice(-VERBATIM_TAIL) : emails;
    if (compress) {
      out.push(`-- ${older.length} earlier emails, one line each --`);
      for (const e of older) {
        const fresh = splitQuoted(e.body).fresh.replace(/^(hi|hello|hey)[^\n]*\n+/i, '').replace(/\s+/g, ' ');
        const amt = parseAmounts(fresh).at(-1);
        out.push(`${label.get(e.id)} [${longDate(e.date)}] ${e.direction === 'inbound' ? 'BRAND' : 'US'} ${e.from.name}: ${fresh.slice(0, 140)}${fresh.length > 140 ? '…' : ''}${amt ? `  {offer ${inr(amt)}}` : ''}`);
      }
      out.push(`-- latest ${recent.length}, verbatim --`);
    }
    for (const e of recent) {
      out.push(`${label.get(e.id)} [${longDate(e.date)}] ${e.direction.toUpperCase()} ${e.from.name} <${e.from.email}>`);
      out.push(splitQuoted(e.body).fresh);
      out.push('');
    }
  });
  const queued = s.links.filter((l) => l.status === 'pending' && l.cls === 'review' && l.candidates[0]?.enquiryId === enq.id);
  if (queued.length) out.push(`# EXCLUDED: ${queued.length} email(s) awaiting human review are NOT in context.`);
  return out.join('\n');
}

/** What the draft endpoint receives: the context packet plus the facts the rules have already worked out. */
export function draftInput(s: State, enq: Enquiry, base: Draft) {
  const a = assess(s, enq);
  const artist = artistOf(s, enq);
  const metAsk = !!a.lastBrand && !!a.lastArtist && a.lastArtist.date < a.lastBrand.date && a.lastBrand.amount >= a.lastArtist.amount;
  return {
    enquiryTitle: enq.title,
    artist: artist?.name ?? 'not assigned yet',
    brand: enq.brandName,
    status: enq.status,
    mode: base.mode,
    recommendedCounter: base.mode === 'counter' && a.yourMove && !metAsk && a.counter ? inr(a.counter) : undefined,
    brandMetAsk: metAsk,
    rateCardTotal: inr(a.rate),
    floor: inr(a.floor),
    replyTo: base.to,
    signOff: `${s.settings.me.name}\n${enq.agency}`,
    conversation: contextPacket(s, enq),
  };
}

export interface CitationCheck {
  /** The cited email contains the claim's figures (or the claim has none to check). */
  ok: boolean;
  /** The email that actually contains them, when the model cited the wrong one. */
  actual?: string;
  /** No email contains them at all. */
  unsupported?: boolean;
}

/** Does the email a model cites actually contain the figures in its claim? */
export function checkCitation(s: State, enq: Enquiry, c: { claim: string; email: string }): CitationCheck {
  const amounts = parseAmounts(c.claim);
  if (!amounts.length) return { ok: true };
  const labels = emailLabels(s, enq);
  const byLabel = new Map([...labels].map(([id, l]) => [l, s.emails.find((e) => e.id === id)!]));
  const has = (label: string) => {
    const e = byLabel.get(label.trim().toUpperCase());
    if (!e) return false;
    const inEmail = new Set(parseAmounts(e.body));
    return amounts.every((a) => inEmail.has(a));
  };
  if (has(c.email)) return { ok: true };
  const actual = [...byLabel.keys()].find(has);
  return actual ? { ok: false, actual } : { ok: false, unsupported: true };
}
