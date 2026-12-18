import type { Email, Enquiry, InboundInput, LinkDecision, State } from '../types';
import { uid } from '../lib/format';
import { extract } from './extract';
import { runLinker } from './linker';
import { emailsOfThread } from './select';
import { deliverables, domainOf, normSubject, parseAmounts, splitQuoted } from './text';

/** Record any amount in the new part of an email as an offer on the enquiry. */
function attachEmail(s: State, enquiryId: string, email: Email) {
  const enq = s.enquiries.find((e) => e.id === enquiryId);
  if (!enq) return;
  if (email.date > enq.updatedAt) enq.updatedAt = email.date;
  const amounts = parseAmounts(splitQuoted(email.body).fresh);
  const amount = amounts.at(-1);
  const by = email.direction === 'inbound' ? 'brand' : 'artist';
  // Restating your own side's latest number ("before we finalise at ₹1,77,000") is not a new offer.
  const latestSameSide = [...enq.offers].filter((o) => o.by === by).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const restated = latestSameSide?.amount === amount;
  if (amount && amount >= 10000 && !restated && !enq.offers.some((o) => o.emailId === email.id)) {
    enq.offers.push({ id: uid('of'), by, amount, date: email.date, emailId: email.id });
    if (enq.status === 'new') enq.status = 'negotiation';
  }
}

function detachEmails(s: State, emailIds: Set<string>) {
  for (const e of s.enquiries) e.offers = e.offers.filter((o) => !o.emailId || !emailIds.has(o.emailId));
}

function createEnquiryFromEmail(s: State, email: Email, link: LinkDecision): Enquiry {
  const x = extract({ from: email.from, to: email.to, subject: email.subject, body: email.body }, s);
  // Only one artist identified → use it. Several → leave it to a person (the picker offers those first).
  const artist = x.artists.length === 1 ? s.artists.find((a) => a.id === x.artists[0]) : undefined;
  const brand =
    s.brands.find((b) => b.domains.includes(x.domain)) ?? s.brands.find((b) => x.brands.includes(b.id));
  const brandName = brand?.name ?? (x.isFreemail ? x.sender.name : domainOf(x.sender.email).split('.')[0]!.replace(/^\w/, (c) => c.toUpperCase()));
  const short = brand?.short ?? brandName;
  const deliv = deliverables(x.fresh);
  const privateBooking = !brand && x.isFreemail;
  const tags = [privateBooking ? 'Private Event' : 'Brand Opportunity', 'New thread'];
  if (link.guardrails.some((g) => g.id === 'low_signal')) tags.push('Low signal');
  if (!artist) tags.push('Needs artist');
  if (x.artists.length > 1) tags.push('Multiple artists');
  const enq: Enquiry = {
    id: uid('enq'),
    // A person on a personal address with no company named is a private booking (wedding, party, college fest).
    title: artist ? (privateBooking ? `Private Event · ${x.sender.name} X ${artist.name}` : `Collaboration Interest ${short} X ${artist.name}`) : `${normSubject(email.subject)}`,
    artistId: artist?.id ?? null,
    brandId: brand?.id ?? null,
    brandName,
    agency: 'OML',
    contact: { name: x.sender.name, email: x.sender.email, phone: x.phones[0] },
    timeline: 'TBD',
    status: 'new',
    tags,
    package: deliv.map((d) => ({ item: d === 'reel' ? 'Instagram Reel' : d === 'post' ? 'Post' : d === 'story' ? 'Story' : 'Live Set', qty: 1 })),
    offers: [],
    createdAt: email.date,
    updatedAt: email.date,
    notes: '',
    originLinkId: link.id,
    artistOptions: x.artists.length > 1 ? x.artists : undefined,
  };
  s.enquiries.push(enq);
  return enq;
}

/**
 * The mail server delivering a message into the platform.
 * Inbound mail runs through the linker; outbound mail (sent from the platform) follows its parent thread.
 */
export function ingest(s: State, input: InboundInput, direction: 'inbound' | 'outbound', opts: { viaPlatform?: boolean } = {}) {
  const date = input.date ?? new Date().toISOString();
  const parent = input.inReplyTo ? s.emails.find((e) => e.messageId === input.inReplyTo) : undefined;
  let thread = parent ? s.threads.find((t) => t.id === parent.mailThreadId) : undefined;
  const isNewThread = !thread;

  // Linker runs before the email is stored so it never matches itself.
  const decision = direction === 'inbound' && (isNewThread || thread?.enquiryId) ? runLinker({ ...input, date }, s) : null;

  if (!thread) {
    thread = { id: uid('t'), subject: input.subject, enquiryId: null, createdAt: date };
    s.threads.push(thread);
  }
  const email: Email = {
    id: uid('em'),
    messageId: `<${uid('m')}@${domainOf(input.from.email)}>`,
    inReplyTo: input.inReplyTo,
    references: parent ? [...parent.references, parent.messageId] : [],
    mailThreadId: thread.id,
    from: input.from,
    to: input.to,
    cc: input.cc ?? [],
    subject: input.subject,
    body: input.body,
    date,
    direction,
    sentViaPlatform: opts.viaPlatform,
  };
  s.emails.push(email);

  if (!decision) {
    // Outbound reply, or an inbound reply inside a thread that is still awaiting review.
    if (thread.enquiryId) attachEmail(s, thread.enquiryId, email);
    return { email, link: undefined as LinkDecision | undefined };
  }

  decision.emailId = email.id;
  decision.mailThreadId = thread.id;

  switch (decision.cls) {
    case 'header_match':
      attachEmail(s, decision.enquiryId!, email);
      break;
    case 'auto_link':
      thread.enquiryId = decision.enquiryId;
      thread.linkId = decision.id;
      attachEmail(s, decision.enquiryId!, email);
      break;
    case 'review':
    case 'not_enquiry':
      thread.enquiryId = null;
      thread.linkId = decision.id;
      break;
    case 'new_enquiry': {
      const enq = createEnquiryFromEmail(s, email, decision);
      thread.enquiryId = enq.id;
      thread.linkId = decision.id;
      decision.enquiryId = enq.id;
      attachEmail(s, enq.id, email);
      break;
    }
  }
  // Any draft written before this email is stale now.
  const target = s.enquiries.find((e) => e.id === thread!.enquiryId);
  if (target) delete target.draft;
  s.links.push(decision);
  return { email, link: decision };
}

export type Resolution = { type: 'link'; enquiryId: string } | { type: 'new' } | { type: 'ignore' };

/** Human-in-the-loop: confirm, re-route, split out or ignore a linker decision. */
export function resolveLink(s: State, linkId: string, r: Resolution) {
  const link = s.links.find((l) => l.id === linkId);
  if (!link) return;
  const thread = s.threads.find((t) => t.id === link.mailThreadId);
  if (!thread) return;
  const emails = emailsOfThread(s, thread.id);
  const createdByLink = s.enquiries.find((e) => e.originLinkId === link.id);
  const previous = thread.enquiryId;
  detachEmails(s, new Set(emails.map((e) => e.id)));

  let finalId: string | null = null;
  if (r.type === 'link') {
    if (createdByLink && createdByLink.id !== r.enquiryId) s.enquiries = s.enquiries.filter((e) => e.id !== createdByLink.id);
    finalId = r.enquiryId;
  } else if (r.type === 'new') {
    finalId = createdByLink?.id ?? createEnquiryFromEmail(s, emails[0]!, link).id;
  } else {
    if (createdByLink) s.enquiries = s.enquiries.filter((e) => e.id !== createdByLink.id);
  }

  thread.enquiryId = finalId;
  if (finalId) emails.forEach((e) => attachEmail(s, finalId!, e));
  // Only enquiries whose set of threads changed get a fresh draft; confirming in place keeps the human's edits.
  if (previous !== finalId) {
    for (const id of [previous, finalId]) {
      const e = s.enquiries.find((x) => x.id === id);
      if (e) delete e.draft;
    }
  }

  const predicted = link.cls === 'new_enquiry' ? 'new' : link.cls === 'auto_link' ? link.enquiryId : link.candidates[0]?.enquiryId;
  const actual = r.type === 'link' ? r.enquiryId : r.type;
  link.status = r.type === 'ignore' ? 'ignored' : predicted === actual ? 'confirmed' : 'overridden';
  link.resolution = { type: r.type, enquiryId: finalId, at: new Date().toISOString() };
  link.enquiryId = finalId;
}
