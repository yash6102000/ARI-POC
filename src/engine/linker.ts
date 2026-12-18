import type { Candidate, Enquiry, FeatureScore, GuardrailHit, InboundInput, LinkClass, LinkDecision, Resolution, State, TraceNode } from '../types';
import { pct, uid } from '../lib/format';
import { extract, summarizeExtracted, type Extracted } from './extract';
import { emailsOfEnquiry, enquiryDomains, participants, threadsOf } from './select';
import { containment, datesIn, itemToDeliverable, jaccard, mentions, normSubject, phones as findPhones, refCodes, sentDays, similarName, splitQuoted, tokens } from './text';

/** Feature weights sum to 1. Tuned against the eval set in engine/scenarios.ts. */
export const WEIGHTS = {
  sender: 0.23,
  artist: 0.21,
  domain: 0.12,
  quote: 0.12,
  brand: 0.09,
  topic: 0.08,
  commercial: 0.05,
  subject: 0.04,
  phone: 0.03,
  recency: 0.03,
} as const;

/** Shared, per-email context for scoring every candidate. */
export interface LinkCtx {
  sharedDomain: boolean;
  now: number;
  /** All tokens from each enquiry's history (every thread, every email). */
  enqTokens: Map<string, Set<string>>;
  /** In how many enquiries each token appears, so we can find terms unique to one conversation. */
  df: Map<string, number>;
  /** People, brand and artist names are scored elsewhere, so they are excluded from topic terms. */
  nameTokens: Set<string>;
}

/** Auto-link bar under the sole-conversation rule (see Classify). */
export const SOLE_CONVERSATION_MIN = 0.5;

export const PENALTIES ={ artistConflict: -0.35, closed: -0.1, newIntent: -0.1 } as const;

const DAY = 86_400_000;

function feature(key: keyof typeof WEIGHTS, label: string, value: number, detail: string): FeatureScore {
  const w = WEIGHTS[key];
  return { key, label, weight: w, value, contribution: +(w * value).toFixed(4), detail };
}

/** Phone numbers known for an enquiry: the contact's, plus any in the signatures of its emails. */
export const phonesOf = (s: State, enq: Enquiry) =>
  new Set([enq.contact.phone, ...emailsOfEnquiry(s, enq.id).flatMap((e) => findPhones(e.body))].filter(Boolean) as string[]);

const VIA_RANK: Record<string, number> = { domain: 0, signature: 1, mention: 2 };

/** Node outputs for "which artist / which company / who is this": what was decided and how. */
export function resolveEntities(x: Extracted, s: State, targetId: string | null | undefined, identity: string): Resolution {
  const target = s.enquiries.find((e) => e.id === targetId);
  const artistName = (id: string) => s.artists.find((a) => a.id === id)?.name ?? id;
  let artistId: string | null = null;
  let artistVia: string;
  if (x.artistEvidence.length === 1) {
    artistId = x.artistEvidence[0]!.id;
    artistVia = `${x.artistEvidence[0]!.via}: ${x.artistEvidence[0]!.text}`;
  } else if (x.artistEvidence.length > 1) {
    artistVia = `ambiguous (${x.artistEvidence.map((e) => artistName(e.id)).join(', ')}): a person picks`;
  } else if (target?.artistId) {
    artistId = target.artistId;
    artistVia = `not named, inferred from the matched conversation "${target.title}"`;
  } else artistVia = 'not found: a person picks';

  const ev = [...x.brandEvidence].sort((a, b) => (VIA_RANK[a.via] ?? 9) - (VIA_RANK[b.via] ?? 9))[0];
  let brand: string | null = null;
  let brandVia: string;
  if (ev) {
    brand = s.brands.find((b) => b.id === ev.id)?.short ?? ev.id;
    brandVia = `${ev.via}: ${ev.text}${x.lookalike && ev.via !== 'domain' ? ` (claimed only: ${x.domain} is not a real ${brand} domain)` : ''}`;
  } else if (target) {
    brand = s.brands.find((b) => b.id === target.brandId)?.short ?? target.brandName;
    brandVia = `inferred from the matched conversation "${target.title}"`;
  } else if (!x.isFreemail && !x.isInternal && !x.lookalike) {
    brand = x.domain.split('.')[0]!.replace(/^\w/, (c) => c.toUpperCase());
    brandVia = `unregistered domain ${x.domain}`;
  } else brandVia = x.lookalike ? `none: ${x.domain} imitates ${x.lookalike}` : 'none: personal address, no company named';
  return { identity, artistId, artistVia, brand, brandVia };
}

export function scoreCandidate(x: Extracted, enq: Enquiry, s: State, ctx: LinkCtx): Candidate {
  const { sharedDomain, now } = ctx;
  const parts = participants(s, enq);
  const emails = emailsOfEnquiry(s, enq.id);
  const artist = s.artists.find((a) => a.id === enq.artistId);
  const f: FeatureScore[] = [];
  const p: FeatureScore[] = [];

  // 1. Sender identity — the same person can arrive on a new address, so several ways to recognise them:
  //    exact address → phone in the signature → a known contact on To/Cc → same name → similar name → names a contact
  const knownPhones = phonesOf(s, enq);
  const exact = parts.find((q) => q.email === x.sender.email);
  const phoneId = !exact ? x.phones.find((ph) => knownPhones.has(ph)) : undefined;
  const looped = !exact && !phoneId ? parts.find((q) => x.ccAddrs.includes(q.email)) : undefined;
  const sameName = !exact && !phoneId && !looped && x.sender.name ? parts.find((q) => q.name && q.name.toLowerCase() === x.sender.name.toLowerCase()) : undefined;
  const similar = !exact && !phoneId && !looped && !sameName ? parts.find((q) => q.name && similarName(x.sender.name, q.name)) : undefined;
  const mentioned = !exact && !phoneId && !looped && !sameName && !similar ? parts.find((q) => q.name && mentions(x.fresh, q.name.split(' ')[0]!)) : undefined;
  f.push(
    exact
      ? feature('sender', 'Sender', 1, `${x.sender.email} is already on this enquiry`)
      : phoneId
        ? feature('sender', 'Sender', 0.8, `New address, but the signature phone ${phoneId} belongs to a contact on this enquiry`)
      : looped
        ? feature('sender', 'Sender', 0.7, `New sender, but ${looped.email} from this enquiry is on To/Cc`)
      : sameName
        ? feature('sender', 'Sender', 0.6, `Same display name as ${sameName.email} (different address)`)
        : similar
          ? feature('sender', 'Sender', 0.5, `Name "${x.sender.name}" looks like ${similar.name} (${similar.email})`)
        : mentioned
          ? feature('sender', 'Sender', 0.4, `New sender, but mentions ${mentioned.name} who is on this enquiry`)
          : feature('sender', 'Sender', 0, 'Sender not seen on this enquiry'),
  );

  // 2. Org domain
  const domains = enquiryDomains(s, enq);
  if (x.isFreemail || x.isInternal) f.push(feature('domain', 'Org domain', 0, `${x.domain} ignored (${x.isFreemail ? 'free-mail' : 'internal'} domain)`));
  else if (domains.includes(x.domain))
    f.push(feature('domain', 'Org domain', sharedDomain ? 0.5 : 1, sharedDomain ? `${x.domain} matches, but is shared with other artists' enquiries` : `${x.domain} matches exclusively`));
  else f.push(feature('domain', 'Org domain', 0, `${x.domain} not associated`));

  // 3. Artist
  const artistHit = enq.artistId != null && x.artists.includes(enq.artistId);
  const typo = artistHit ? x.fuzzyArtists?.find((t) => t.endsWith(artist?.name ?? '\u0000')) : undefined;
  f.push(feature('artist', 'Artist', artistHit ? 1 : 0, artistHit ? (typo ? `Mentions ${typo} (typo-tolerant)` : `Mentions ${artist?.name}`) : 'Artist not mentioned'));
  if (x.artists.length && !artistHit) {
    const names = x.artists.map((id) => s.artists.find((a) => a.id === id)?.name).join(', ');
    p.push({ key: 'artist_conflict', label: 'Artist conflict', weight: PENALTIES.artistConflict, value: 1, contribution: PENALTIES.artistConflict, detail: `Mentions ${names}, not ${artist?.name ?? 'this artist'}` });
  }

  // 4. Brand
  const brandHit = enq.brandId != null && x.brands.includes(enq.brandId);
  f.push(feature('brand', 'Brand', brandHit ? 1 : 0, brandHit ? `Refers to ${enq.brandName}` : 'Brand not referenced'));

  // 5. References to the earlier conversation, strongest first:
  //    a shared reference code (PO-77812) → the date of an earlier email ("my mail dated 03/12") →
  //    the subject of an earlier email quoted in the body → quoted text that matches an earlier email.
  const history = emails.map((e) => `${e.subject}\n${e.body}`).join('\n');
  const code = x.refCodes?.find((c) => refCodes(history).includes(c));
  const sentOn = new Set(emails.flatMap((e) => sentDays(e.date)));
  const mailDay = x.mailDateRefs?.find((d) => sentOn.has(d));
  const freshTok = tokens(x.fresh);
  const refersBack = !!x.followUp || /\b(subject|regarding|re:|my (?:earlier |previous |last )?e?-?mail)\b|["“][^"”]{8,}["”]/i.test(x.fresh);
  const subjRef = threadsOf(s, enq.id)
    .map((t) => normSubject(t.subject))
    .find((sub) => {
      // Brand, artist and people's names are scored elsewhere; the subject's OTHER words must be quoted.
      const st = new Set([...tokens(sub)].filter((w) => !ctx.nameTokens.has(w) && !/^\d+$/.test(w)));
      let hit = 0;
      st.forEach((w) => freshTok.has(w) && hit++);
      // Two shared words count only when the email is plainly referring back; otherwise it needs three.
      return st.size >= 2 && hit / st.size >= 0.6 && (hit >= 3 || (hit >= 2 && refersBack));
    });
  let bestQuote = 0;
  if (x.quoted) {
    const q = tokens(x.quoted);
    for (const e of emails) bestQuote = Math.max(bestQuote, containment(q, tokens(e.body)));
  }
  const quoteVal = bestQuote >= 0.3 ? Math.min(1, bestQuote) : 0;
  f.push(
    code
      ? feature('quote', 'Earlier-email reference', 1, `Reference ${code} appears in this enquiry's emails`)
      : mailDay
        ? feature('quote', 'Earlier-email reference', 0.8, `Refers to an email sent on ${mailDay}, and this enquiry has one`)
        : subjRef
          ? feature('quote', 'Earlier-email reference', 0.8, `Mentions the earlier subject "${subjRef}"`)
          : quoteVal
            ? feature('quote', 'Earlier-email reference', +quoteVal.toFixed(2), `${pct(bestQuote)} of the quoted text matches an email on this enquiry`)
            : feature('quote', 'Earlier-email reference', 0, x.quoted ? 'Quoted text does not match this enquiry' : 'No reference to an earlier email'),
  );

  // 6. Distinctive topic terms: words in the new email that, across all open enquiries, appear only in THIS
  //    enquiry's history. The longer the earlier thread, the more of these there are, so a new thread that never
  //    names the artist ("the Superstar Sessions PO", "whitelisting", "Bandra call sheet") still finds its home.
  const mine = ctx.enqTokens.get(enq.id) ?? new Set<string>();
  const distinct = [...tokens(`${x.subject}\n${x.fresh}`)].filter((t) => !ctx.nameTokens.has(t) && !/^\d+$/.test(t) && mine.has(t) && ctx.df.get(t) === 1);
  f.push(
    feature('topic', 'Topic terms', Math.min(1, +(distinct.length / 4).toFixed(2)), distinct.length ? `Only this enquiry's history mentions: ${distinct.slice(0, 6).join(', ')}` : 'No distinctive shared terms'),
  );

  // 7. Subject similarity
  const subjects = [enq.title, ...threadsOf(s, enq.id).map((t) => normSubject(t.subject))];
  const exactSubject = x.subject.length > 8 && threadsOf(s, enq.id).some((t) => normSubject(t.subject).toLowerCase() === x.subject.toLowerCase());
  const subj = exactSubject ? 1 : Math.max(0, ...subjects.map((t) => jaccard(x.subjectTokens, tokens(t))));
  f.push(
    feature('subject', 'Subject', +subj.toFixed(2), exactSubject ? 'Identical subject to an existing thread (headers were probably stripped)' : `Token overlap ${pct(subj)} with closest subject`),
  );

  // 8. Commercial overlap (amounts near offers, same deliverables)
  const nearOffer = x.amounts.find((a) => enq.offers.some((o) => Math.abs(o.amount - a) / o.amount <= 0.15));
  const enqDeliv = new Set(enq.package.map((pk) => itemToDeliverable(pk.item)));
  const delivHit = x.deliverables.filter((d) => enqDeliv.has(d));
  // Same event date: for bookings (weddings, gigs) the date is as identifying as the price.
  const enqDates = new Set(datesIn([enq.timeline, ...emails.map((e) => e.body)].join('\n')));
  const sameDate = datesIn(`${x.subject}\n${x.fresh}`).find((d) => enqDates.has(d));
  f.push(
    nearOffer
      ? feature('commercial', 'Commercials', 1, `₹${nearOffer.toLocaleString('en-IN')} is within 15% of an offer on this enquiry${sameDate ? `, same date ${sameDate}` : ''}`)
      : sameDate
        ? feature('commercial', 'Commercials', 1, `Same event date (${sameDate}) as this enquiry`)
      : delivHit.length
        ? feature('commercial', 'Commercials', 0.5, `Same deliverables: ${delivHit.join(', ')}`)
        : feature('commercial', 'Commercials', 0, 'No commercial overlap'),
  );

  // 9. Phone / signature
  const phoneHit = x.phones.find((ph) => knownPhones.has(ph));
  f.push(feature('phone', 'Signature phone', phoneHit ? 1 : 0, phoneHit ? `Phone ${phoneHit} matches signature` : 'No matching phone'));

  // 10. Recency
  const days = (now - Date.parse(enq.updatedAt)) / DAY;
  const rec = days <= 14 ? 1 : days <= 60 ? 0.5 : 0;
  f.push(feature('recency', 'Recency', rec, `Last activity ${Math.max(0, Math.round(days))}d ago`));

  if (enq.status === 'rejected' || enq.status === 'archived')
    p.push({ key: 'closed', label: 'Closed enquiry', weight: PENALTIES.closed, value: 1, contribution: PENALTIES.closed, detail: `Enquiry is ${enq.status}` });
  if (x.newIntent)
    p.push({ key: 'new_intent', label: 'New-brief language', weight: PENALTIES.newIntent, value: 1, contribution: PENALTIES.newIntent, detail: 'Sender says this is a new / separate campaign' });

  const raw = [...f, ...p].reduce((sum, ft) => sum + ft.contribution, 0);
  const strongSignals = f.filter(
    (ft) =>
      (ft.key === 'sender' && ft.value >= 0.6) ||
      (ft.key === 'artist' && ft.value === 1) ||
      (ft.key === 'quote' && ft.value >= 0.5) ||
      (ft.key === 'topic' && ft.value >= 0.75) ||
      (ft.key === 'subject' && ft.value === 1) ||
      (ft.key === 'phone' && ft.value === 1) ||
      (ft.key === 'domain' && ft.value === 1),
  ).length;

  return { enquiryId: enq.id, score: +Math.max(0, Math.min(1, raw)).toFixed(3), features: f, penalties: p, strongSignals };
}

/**
 * The linking pipeline. Pure: reads state, never mutates it.
 *   Ingest → Header match → Extract → Resolve identity → Resolve brand → Resolve artist → Guardrails → Retrieve → Score
 *   → Rank → Classify → Human review
 */
export function runLinker(input: InboundInput, s: State): LinkDecision {
  const now = input.date ? Date.parse(input.date) : Date.now();
  const trace: TraceNode[] = [];
  const guardrails: GuardrailHit[] = [];
  const T = s.settings;
  const enqName = (id: string) => s.enquiries.find((e) => e.id === id)?.title ?? id;

  trace.push({ node: 'Ingest', status: 'ok', detail: `${input.from.email} · "${input.subject}"` });
  const x = extract(input, s);

  const base = {
    id: uid('lk'),
    emailId: '',
    mailThreadId: '',
    extracted: summarizeExtracted(x),
    createdAt: new Date(now).toISOString(),
  };

  // Header match: deterministic, wins over everything.
  const parent = input.inReplyTo ? s.emails.find((e) => e.messageId === input.inReplyTo) : undefined;
  const parentThread = parent && s.threads.find((t) => t.id === parent.mailThreadId);
  if (parentThread?.enquiryId) {
    trace.push({ node: 'Header match', status: 'ok', detail: `In-Reply-To ${parent!.messageId} → existing thread on "${enqName(parentThread.enquiryId)}"` });
    const resolved = resolveEntities(x, s, parentThread.enquiryId, 'same thread (reply headers)');
    return { ...base, cls: 'header_match', enquiryId: parentThread.enquiryId, confidence: 1, margin: 1, candidates: [], guardrails, trace, status: 'auto', resolved };
  }
  trace.push({
    node: 'Header match',
    status: 'skip',
    detail: parent ? 'Parent message found but its thread is not linked yet' : 'No In-Reply-To / References — this is a new mail thread',
  });

  const artistNames = x.artists.map((id) => s.artists.find((a) => a.id === id)?.name).join(', ') || '—';
  trace.push({
    node: 'Extract',
    status: 'ok',
    detail: `sender ${x.sender.email} · artists: ${artistNames} · brands: ${x.brands.join(', ') || '—'} · amounts: ${x.amounts.length} · quote: ${x.hasQuote ? 'yes' : 'no'}`,
  });

  const open = s.enquiries.filter((e) => e.status !== 'archived');

  // ---- Resolve identity: who is this, across addresses ----
  const isTeam = (a: { name: string; email: string }) => s.settings.internalDomains.includes(a.email.split('@')[1] ?? '') || s.settings.team.some((t) => t.name.toLowerCase() === a.name.toLowerCase());
  const people = open.flatMap((e) => participants(s, e).map((p) => ({ ...p, enq: e })));
  const known = people.find((p) => p.email === x.sender.email);
  const byPhone = !known ? open.find((e) => x.phones.some((ph) => phonesOf(s, e).has(ph))) : undefined;
  const byName = !known && !byPhone ? people.find((p) => p.name && (p.name.toLowerCase() === x.sender.name.toLowerCase() || similarName(x.sender.name, p.name))) : undefined;
  let identity = x.teammate
    ? `teammate ${x.teammate.name} writing from a personal address`
    : known
      ? `known contact ${known.name} (${[...new Set(people.filter((p) => p.email === known.email).map((p) => p.enq.title))].join('; ')})`
      : byPhone
        ? `new address, but the phone matches ${byPhone.contact.name} on "${byPhone.title}"`
        : byName
          ? `new address, name matches ${byName.name} <${byName.email}>`
          : `new sender${x.isFreemail ? ' on a personal address' : ` at ${x.domain}`}`;
  if (x.forwardedBy) identity = `forwarded by ${x.forwardedBy.name}; original sender: ${identity}`;
  trace.push({ node: 'Resolve identity', status: known || byPhone || x.teammate ? 'ok' : 'warn', detail: identity });

  // ---- Resolve brand / company ----
  trace.push({
    node: 'Resolve brand',
    status: x.lookalike ? 'block' : x.brandEvidence.length ? 'ok' : 'warn',
    detail: x.lookalike
      ? `${x.domain} imitates ${x.lookalike}: domain NOT trusted`
      : x.brandEvidence.map((e) => `${s.brands.find((b) => b.id === e.id)?.short} via ${e.via} (${e.text})`).join(' · ') || 'no company identified yet',
  });

  // ---- Resolve artist ----
  trace.push({
    node: 'Resolve artist',
    status: x.artistEvidence.length === 1 ? 'ok' : 'warn',
    detail:
      x.artistEvidence.map((e) => `${s.artists.find((a) => a.id === e.id)?.name} via ${e.via} (${e.text})`).join(' · ') ||
      'not named. Will be inferred from the matched conversation, or a person picks',
  });

  // Guardrails that shape scoring
  if (x.forwardedBy)
    guardrails.push({
      id: 'forwarded',
      severity: 'info',
      label: isTeam(x.forwardedBy) ? 'Forwarded by teammate' : 'Forwarded email',
      detail: `${x.forwardedBy.email} forwarded it; scoring the original sender ${x.sender.email}`,
    });
  if (x.teammate)
    guardrails.push({ id: 'teammate_personal', severity: 'warn', label: 'Teammate on a personal address', detail: `${x.teammate.name} is on your team. Treated as internal, never as a brand contact` });
  if (x.lookalike)
    guardrails.push({ id: 'lookalike_domain', severity: 'block', label: 'Lookalike domain', detail: `${x.domain} imitates ${x.lookalike}. Possible impersonation: never auto-linked, never creates an enquiry, and replies stay blocked until verified` });
  if (x.paymentChange)
    guardrails.push({ id: 'payment_change', severity: 'warn', label: 'Payment details change requested', detail: 'Verify by phone with a known contact before acting. Never auto-linked.' });
  if (x.isFreemail)
    guardrails.push({ id: 'freemail', severity: 'info', label: 'Personal email domain', detail: `${x.domain} is a free-mail provider, so the org-domain signal is off` });
  if (x.isInternal)
    guardrails.push({ id: 'internal', severity: 'warn', label: 'Internal sender', detail: 'Sent from your own domain with no forwarded header, so the domain signal is off' });

  const domainHits = x.isFreemail || x.isInternal ? [] : open.filter((e) => enquiryDomains(s, e).includes(x.domain));
  const domainArtists = new Set(domainHits.map((e) => e.artistId));
  const sharedDomain = domainArtists.size > 1;
  if (sharedDomain)
    guardrails.push({ id: 'shared_domain', severity: 'warn', label: 'Shared org domain', detail: `${x.domain} is on ${domainHits.length} enquiries across ${domainArtists.size} artists, so the domain alone cannot decide` });
  if (x.artists.length > 1) guardrails.push({ id: 'multi_artist', severity: 'warn', label: 'Multiple artists mentioned', detail: artistNames });
  if (x.newIntent) guardrails.push({ id: 'new_intent', severity: 'warn', label: 'Sender signals a new brief', detail: 'Language like "new / separate campaign" blocks auto-linking' });
  if (!x.artists.length && !x.brands.length && !x.amounts.length && !x.deliverables.length && !x.followUp && !x.refCodes?.length && !x.mailDateRefs?.length)
    guardrails.push({ id: 'low_signal', severity: 'warn', label: 'Low-signal email', detail: 'No artist, brand, amount or deliverable found. This may not be an enquiry at all' });
  trace.push({ node: 'Guardrails', status: guardrails.some((g) => g.severity !== 'info') ? 'warn' : 'ok', detail: guardrails.length ? guardrails.map((g) => g.label).join(' · ') : 'No checks fired' });

  trace.push({ node: 'Retrieve', status: 'ok', detail: `${open.length} non-archived enquiries considered` });
  const nameTokens = new Set<string>();
  const addNames = (n: string) => tokens(n).forEach((t) => nameTokens.add(t));
  s.artists.forEach((a) => [a.name, ...a.aliases].forEach(addNames));
  s.brands.forEach((b) => [b.name, b.short, ...b.aliases].forEach(addNames));
  s.emails.forEach((e) => [e.from, ...e.to].forEach((p) => addNames(p.name)));
  addNames(x.sender.name);
  const enqTokens = new Map(
    open.map((e) => [e.id, tokens([e.title, ...emailsOfEnquiry(s, e.id).map((m) => splitQuoted(m.body).fresh)].join('\n'))] as const),
  );
  const df = new Map<string, number>();
  enqTokens.forEach((set) => set.forEach((t) => df.set(t, (df.get(t) ?? 0) + 1)));
  const ctx: LinkCtx = { sharedDomain, now, enqTokens, df, nameTokens };

  const candidates = open
    .map((e) => scoreCandidate(x, e, s, ctx))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);
  trace.push({ node: 'Score', status: 'ok', detail: `${candidates.length} candidates with a non-zero score (10 features, 3 penalties)` });

  const top = candidates[0];
  const margin = top ? +(top.score - (candidates[1]?.score ?? 0)).toFixed(3) : 0;
  trace.push({
    node: 'Rank',
    status: top ? 'ok' : 'skip',
    detail: candidates.slice(0, 3).map((c, i) => `#${i + 1} ${enqName(c.enquiryId)} ${pct(c.score)}`).join(' · ') || 'No candidates',
  });

  let cls: LinkClass;
  const reasons: string[] = [];

  if (x.autoReply)
    guardrails.push({ id: 'auto_reply', severity: 'warn', label: 'Auto-reply / out-of-office', detail: 'Never creates an enquiry and never auto-links. A human files or ignores it.' });

  // No-duplicate rule: one live enquiry per brand × artist. If this email names both, and doesn't say it's a new
  // brief, it is the same deal even when the other evidence is weak, so it goes to review instead of a new enquiry.
  // Private bookings have no brand, so for them "same deal" means the same artist on the same event date.
  const xDates = datesIn(`${x.subject}\n${x.fresh}`);
  const sameEventDate = (e: Enquiry) => {
    const d = new Set(datesIn([e.timeline, ...emailsOfEnquiry(s, e.id).map((m) => m.body)].join('\n')));
    return xDates.some((x1) => d.has(x1));
  };
  const sameDeal = x.newIntent
    ? []
    : open.filter(
        (e) =>
          e.status !== 'rejected' &&
          e.artistId &&
          x.artists.includes(e.artistId) &&
          ((e.brandId && x.brands.includes(e.brandId)) || sameEventDate(e)),
      );

  // Candidates where the sender is recognised as a person on that enquiry (exact address or signature phone).
  // These rules route weak-scoring emails to an existing enquiry, so they must never point at one the email
  // contradicts: a known contact writing about a DIFFERENT artist is starting something new.
  const consistent = candidates.filter((c) => !c.penalties.some((p) => p.key === 'artist_conflict'));
  const knownContact = consistent.filter((c) => (c.features.find((f) => f.key === 'sender')?.value ?? 0) >= 0.8);
  const fv = (c: Candidate, k: string) => c.features.find((f) => f.key === k)?.value ?? 0;
  // A concrete pointer to an earlier email: reference code, email date or earlier subject.
  const referenced = consistent.filter((c) => fv(c, 'quote') >= 0.8);
  // "Following up…" plus something real beyond the artist name: the sender, the topic or the amounts.
  const followUpMatch = x.followUp ? consistent.find((c) => fv(c, 'sender') >= 0.4 || fv(c, 'topic') >= 0.5 || fv(c, 'commercial') === 1) : undefined;

  // Not-an-enquiry rule: fan mail, greetings, "when is the next show". Naming the artist is not a deal, so this never
  // creates or joins an enquiry, whatever the score. Business wording or any amount turns the rule off (see BUSINESS).
  const nonBiz = x.nonBusiness && !x.autoReply && !x.lookalike && !x.paymentChange ? x.nonBusiness : null;
  if (nonBiz) {
    cls = 'not_enquiry';
    reasons.push(nonBiz === 'fan' ? 'fan mail / general question' : 'greeting');
    guardrails.push({
      id: 'non_business',
      severity: 'info',
      label: nonBiz === 'fan' ? 'Fan mail, not a business enquiry' : 'Greeting, not a business enquiry',
      detail: 'No business wording (collaboration, booking, budget, brief, contract…) and no amounts. Kept out of every enquiry; mark it as an enquiry if this is wrong.',
    });
  } else if (!top || top.score < T.reviewThreshold) {
    if (sameDeal.length === 1) {
      const dup = sameDeal[0]!;
      cls = 'review';
      reasons.push(`same deal as open enquiry "${dup.title}"`);
      const why = dup.brandId && x.brands.includes(dup.brandId) ? `${dup.brandName} × ${s.artists.find((a) => a.id === dup.artistId)?.name}` : `the same artist on the same event date`;
      guardrails.push({ id: 'no_duplicate', severity: 'warn', label: 'Would duplicate an open enquiry', detail: `"${dup.title}" already covers ${why}, so this goes to review instead of a new enquiry` });
      candidates.sort((a, b) => Number(b.enquiryId === dup.id) - Number(a.enquiryId === dup.id) || b.score - a.score);
    } else if (referenced.length >= 1 && !x.newIntent) {
      // Reference rule: the email points at a specific earlier email (its date, subject or a reference number) that
      // this enquiry has. That is the conversation, even from a stranger's address. Review, never a new enquiry.
      const rc = referenced[0]!;
      cls = 'review';
      reasons.push(`refers to an earlier email on "${enqName(rc.enquiryId)}"`);
      guardrails.push({ id: 'earlier_reference', severity: 'warn', label: 'Refers to an earlier email', detail: `${rc.features.find((f) => f.key === 'quote')?.detail}. Routed to review instead of creating a new enquiry` });
      candidates.sort((a, b) => Number(b.enquiryId === rc.enquiryId) - Number(a.enquiryId === rc.enquiryId) || b.score - a.score);
    } else if (followUpMatch && !x.newIntent) {
      cls = 'review';
      reasons.push(`follow-up with a concrete match on "${enqName(followUpMatch.enquiryId)}"`);
      guardrails.push({ id: 'follow_up', severity: 'warn', label: 'Follow-up to an existing conversation', detail: 'Says it follows up, and the sender, topic or amounts match this enquiry. Routed to review instead of a new enquiry' });
      candidates.sort((a, b) => Number(b.enquiryId === followUpMatch.enquiryId) - Number(a.enquiryId === followUpMatch.enquiryId) || b.score - a.score);
    } else if (knownContact.length === 1 && !x.newIntent) {
      // Known-contact rule: a person we already deal with (same address, or same phone on a new address) is not a
      // stranger. Their email goes to review against their conversation instead of becoming a new enquiry.
      const kc = knownContact[0]!;
      cls = 'review';
      reasons.push(`known contact on "${enqName(kc.enquiryId)}"`);
      guardrails.push({
        id: 'known_contact',
        severity: 'warn',
        label: 'Known contact, weak content match',
        detail: `${kc.features.find((f) => f.key === 'sender')?.detail}. Routed to review instead of creating a new enquiry`,
      });
      candidates.sort((a, b) => Number(b.enquiryId === kc.enquiryId) - Number(a.enquiryId === kc.enquiryId) || b.score - a.score);
    } else if (x.autoReply || x.lookalike || x.paymentChange) {
      cls = 'review';
      reasons.push(x.lookalike ? 'lookalike domain' : x.paymentChange ? 'payment change' : 'auto-reply');
    } else {
      cls = 'new_enquiry';
      reasons.push(top ? `best match ${pct(top.score)} < review threshold ${pct(T.reviewThreshold)}` : 'no candidates');
      if (x.followUp || x.mailDateRefs?.length || x.refCodes?.length)
        guardrails.push({ id: 'follow_up_unmatched', severity: 'warn', label: 'Says it is a follow-up, but nothing matched', detail: 'No earlier email, reference, person or topic on any open enquiry matches, so a new enquiry is created. Check it against older or archived mail.' });
    }
  } else {
    // Sole-conversation rule: a known sender (exact address) who has exactly ONE open conversation with us, and that
    // conversation is the top match, may auto-link from a lower score if the evidence is broad (≥3 strong signals).
    // This is the "long thread, then they start a fresh email" case. Contradictions below still force review.
    const senderEnquiries = open.filter((e) => participants(s, e).some((p) => p.email === x.sender.email));
    const sole =
      senderEnquiries.length === 1 &&
      senderEnquiries[0]!.id === top.enquiryId &&
      top.strongSignals >= 3 &&
      top.score >= SOLE_CONVERSATION_MIN;
    if (sole)
      guardrails.push({
        id: 'sole_conversation',
        severity: 'info',
        label: 'Sole open conversation with this sender',
        detail: `${x.sender.email} is only on "${enqName(top.enquiryId)}" and ${top.strongSignals} independent signals agree, so the auto-link bar drops to ${pct(SOLE_CONVERSATION_MIN)}`,
      });
    const bar = sole ? SOLE_CONVERSATION_MIN : T.autoLinkThreshold;
    if (top.score < bar) reasons.push(`${pct(top.score)} < auto-link threshold ${pct(bar)}`);
    if (margin < T.minMargin) {
      reasons.push(`margin ${pct(margin)} < ${pct(T.minMargin)}`);
      guardrails.push({ id: 'ambiguous', severity: 'warn', label: 'Ambiguous match', detail: `Top two candidates are within ${pct(margin)} of each other` });
    }
    if (top.strongSignals < 2) {
      reasons.push(`${top.strongSignals} strong signal`);
      guardrails.push({ id: 'single_signal', severity: 'warn', label: 'Not enough independent evidence', detail: 'Auto-linking needs at least 2 strong signals (sender, artist, quoted history, topic terms, phone, exclusive domain)' });
    }
    if (x.artists.length > 1) reasons.push('multiple artists');
    if (x.newIntent) reasons.push('new-brief language');
    if (x.isInternal) reasons.push('internal sender');
    if (x.autoReply) reasons.push('auto-reply');
    if (x.lookalike) reasons.push('lookalike domain');
    if (x.paymentChange) reasons.push('payment change');
    const topEnq = open.find((e) => e.id === top.enquiryId);
    if (topEnq && (topEnq.status === 'rejected' || topEnq.status === 'archived')) {
      reasons.push(`matches a ${topEnq.status} enquiry`);
      guardrails.push({ id: 'closed_enquiry', severity: 'warn', label: 'Matches a closed enquiry', detail: `"${topEnq.title}" is ${topEnq.status}. Reopening a closed deal needs a human.` });
    }
    cls = reasons.length ? 'review' : 'auto_link';
  }

  const best = candidates[0];
  trace.push({
    node: 'Classify',
    status: cls === 'auto_link' ? 'ok' : 'warn',
    detail:
      cls === 'auto_link'
        ? `AUTO-LINK → ${enqName(best!.enquiryId)} (${pct(best!.score)}, margin ${pct(margin)}, ${best!.strongSignals} strong signals)`
        : cls === 'review'
          ? `REVIEW: ${reasons.join('; ')}`
          : cls === 'not_enquiry'
            ? `NOT AN ENQUIRY: ${reasons.join('; ')}`
            : `NEW ENQUIRY: ${reasons.join('; ')}`,
  });
  trace.push({
    node: 'Human review',
    status: 'warn',
    detail:
      cls === 'auto_link'
        ? 'Attached provisionally. Replies stay blocked until a human confirms'
        : cls === 'review'
          ? 'Queued for review and not attached to any enquiry'
          : cls === 'not_enquiry'
            ? 'Not attached to any enquiry and no enquiry created. Listed in Review in case it was misread'
            : 'Provisional enquiry created, waiting for confirmation',
  });

  const resolved = resolveEntities(x, s, cls === 'new_enquiry' || cls === 'not_enquiry' ? null : best?.enquiryId, identity);
  return {
    ...base,
    resolved,
    cls,
    enquiryId: cls === 'auto_link' ? best!.enquiryId : null,
    // A fan mail's "best match" is only the artist's name: showing it as a confidence would mislead.
    confidence: cls === 'not_enquiry' ? 0 : (best?.score ?? 0),
    margin,
    candidates: candidates.slice(0, 5),
    guardrails,
    trace,
    status: 'pending',
  };
}
