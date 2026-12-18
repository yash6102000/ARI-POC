import type { Addr, Evidence, ExtractedSummary, InboundInput, State } from '../types';
import { isFreemail, isInternalEmail } from './select';
import {
  AUTO_REPLY_BODY, AUTO_REPLY_SUBJECT, FOLLOW_UP, nonBusinessKind, NEW_INTENT, PAYMENT_CHANGE, mailDateRefs, refCodes, deliverables, domainOf, fuzzyMention, levenshtein, mentions, normSubject, parseAmounts,
  parseForward, phones, splitQuoted, tokens,
} from './text';

export interface Extracted extends ExtractedSummary {
  /** External addresses on To/Cc (people looped in on the new thread). */
  ccAddrs: string[];
  subject: string;
  subjectTokens: Set<string>;
  fresh: string;
  quoted: string;
  full: string;
  isFreemail: boolean;
  isInternal: boolean;
  artistEvidence: Evidence[];
  brandEvidence: Evidence[];
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Registered brand domain that `domain` imitates: one or two letters off, or the brand name inside an unregistered domain. */
export function lookalikeOf(s: State, domain: string): string | undefined {
  if (!domain || s.settings.freemailDomains.includes(domain) || s.settings.internalDomains.includes(domain)) return undefined;
  const registered = s.brands.flatMap((b) => b.domains);
  if (registered.includes(domain)) return undefined;
  const close = registered.find((d) => levenshtein(domain, d) <= 2);
  if (close) return close;
  const label = domain.split('.')[0]!;
  const brand = s.brands.find((b) => b.aliases.some((a) => a.length >= 4 && label.includes(a.replace(/\s+/g, ''))));
  return brand ? brand.domains[0] : undefined;
}

/**
 * Node: Extract. Turns a raw email into the signals the linker scores on, and records HOW each was found:
 * - forwarded mail (by anyone) is unwrapped to its original sender
 * - a teammate on a personal address is treated as internal
 * - artist: dedicated inbox → name/alias → typo → @handle → song title
 * - brand: registered domain → name in the signature → name in the text
 */
export function extract(input: InboundInput, s: State): Extracted {
  let sender: Addr = { name: input.from.name, email: input.from.email.toLowerCase() };
  let forwardedBy: Addr | undefined;
  let body = input.body;
  let subject = normSubject(input.subject);

  // A teammate writing from Gmail is still one of us: never a brand contact.
  const teammate = isFreemail(s, sender.email) ? s.settings.team.find((t) => sameName(t.name, sender.name)) : undefined;

  const fw = parseForward(body);
  if (fw?.from) {
    forwardedBy = sender;
    sender = fw.from;
    body = fw.content;
    if (fw.subject) subject = normSubject(fw.subject);
  }

  const { fresh, quoted } = splitQuoted(body);
  const domain = domainOf(sender.email);
  const full = `${subject}\n${body}`;
  const freshFull = `${subject}\n${fresh}`;
  const senderIsTeam = !forwardedBy && !!teammate;

  // ---- Artist resolution, strongest evidence first ----
  const artistEvidence: Evidence[] = [];
  const addArtist = (id: string, via: Evidence['via'], text: string) => {
    if (!artistEvidence.some((e) => e.id === id)) artistEvidence.push({ id, via, text });
  };
  const addressed = [...input.to, ...(input.cc ?? [])].map((a) => a.email.toLowerCase());
  for (const a of s.artists) {
    const inbox = a.inboxes.find((i) => addressed.includes(i.toLowerCase()));
    if (inbox) addArtist(a.id, 'inbox', `sent to ${inbox}`);
  }
  for (const a of s.artists) {
    const exact = [a.name, ...a.aliases].find((t) => mentions(full, t));
    if (exact) {
      addArtist(a.id, 'name', exact);
      continue;
    }
    const typo = [a.name, ...a.aliases].map((t) => fuzzyMention(full, t)).find(Boolean);
    if (typo) {
      addArtist(a.id, 'typo', `"${typo}" ≈ ${a.name}`);
      continue;
    }
    const handle = a.handles.find((h) => full.toLowerCase().includes(h.toLowerCase()));
    if (handle) {
      addArtist(a.id, 'handle', handle);
      continue;
    }
    const song = a.songs.find((t) => mentions(full, t));
    if (song) addArtist(a.id, 'song', `song "${song}"`);
  }

  // ---- Brand resolution ----
  const brandEvidence: Evidence[] = [];
  const signature = fresh.split('\n').slice(-5).join('\n');
  for (const b of s.brands) {
    if (b.domains.includes(domain)) brandEvidence.push({ id: b.id, via: 'domain', text: domain });
    else if ([b.name, b.short, ...b.aliases].some((t) => mentions(signature, t))) brandEvidence.push({ id: b.id, via: 'signature', text: `signs off as ${b.name}` });
    else if ([b.short, ...b.aliases].some((t) => mentions(full, t))) brandEvidence.push({ id: b.id, via: 'mention', text: `mentions ${b.short}` });
  }

  return {
    sender,
    forwardedBy,
    teammate: senderIsTeam ? teammate : undefined,
    ccAddrs: addressed.filter((e) => !isInternalEmail(s, e) && e !== sender.email && !s.artists.some((a) => a.inboxes.includes(e))),
    autoReply: AUTO_REPLY_SUBJECT.test(input.subject) || (AUTO_REPLY_BODY.test(fresh) && fresh.length < 600),
    fuzzyArtists: artistEvidence.filter((e) => e.via === 'typo').map((e) => e.text),
    artistEvidence,
    brandEvidence,
    lookalike: lookalikeOf(s, domain),
    paymentChange: PAYMENT_CHANGE.test(fresh),
    followUp: FOLLOW_UP.test(`${input.subject}\n${fresh}`),
    refCodes: refCodes(`${input.subject}\n${body}`),
    mailDateRefs: mailDateRefs(fresh),
    domain,
    subject,
    subjectTokens: tokens(subject),
    fresh,
    quoted,
    full,
    isFreemail: isFreemail(s, sender.email) && !senderIsTeam,
    isInternal: isInternalEmail(s, sender.email) || senderIsTeam,
    artists: artistEvidence.map((e) => e.id),
    brands: brandEvidence.map((e) => e.id),
    amounts: parseAmounts(fresh),
    deliverables: deliverables(freshFull),
    phones: phones(body),
    hasQuote: quoted.length > 0,
    newIntent: NEW_INTENT.test(fresh),
    nonBusiness: nonBusinessKind(`${input.subject}\n${fresh}`, parseAmounts(fresh).length),
  };
}

export const summarizeExtracted = (x: Extracted): ExtractedSummary => ({
  sender: x.sender,
  forwardedBy: x.forwardedBy,
  domain: x.domain,
  artists: x.artists,
  brands: x.brands,
  amounts: x.amounts,
  deliverables: x.deliverables,
  phones: x.phones,
  hasQuote: x.hasQuote,
  newIntent: x.newIntent,
  autoReply: x.autoReply,
  fuzzyArtists: x.fuzzyArtists,
  artistEvidence: x.artistEvidence,
  brandEvidence: x.brandEvidence,
  lookalike: x.lookalike,
  paymentChange: x.paymentChange,
  teammate: x.teammate,
  followUp: x.followUp,
  refCodes: x.refCodes,
  mailDateRefs: x.mailDateRefs,
  nonBusiness: x.nonBusiness,
});
