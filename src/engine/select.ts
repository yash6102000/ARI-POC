import type { Addr, Artist, Email, Enquiry, PackageItem, State } from '../types';
import { domainOf } from './text';

export const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);

export const isInternalEmail = (s: State, email: string) => s.settings.internalDomains.includes(domainOf(email));
export const isFreemail = (s: State, email: string) => s.settings.freemailDomains.includes(domainOf(email));

export const threadsOf = (s: State, enquiryId: string) =>
  s.threads.filter((t) => t.enquiryId === enquiryId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const emailsOfThread = (s: State, threadId: string) =>
  s.emails.filter((e) => e.mailThreadId === threadId).sort(byDate);

export function emailsOfEnquiry(s: State, enquiryId: string): Email[] {
  const ids = new Set(threadsOf(s, enquiryId).map((t) => t.id));
  return s.emails.filter((e) => ids.has(e.mailThreadId)).sort(byDate);
}

/** External people we have exchanged mail with on this enquiry. */
export function participants(s: State, enq: Enquiry): Addr[] {
  const map = new Map<string, Addr>();
  const add = (a: Addr) => {
    const k = a.email.toLowerCase();
    if (!isInternalEmail(s, k) && !map.has(k)) map.set(k, { name: a.name, email: k });
  };
  add(enq.contact);
  for (const e of emailsOfEnquiry(s, enq.id)) [e.from, ...e.to, ...e.cc].forEach(add);
  return [...map.values()];
}

/** Org domains an enquiry is associated with (free-mail and our own domain excluded). */
export function enquiryDomains(s: State, enq: Enquiry): string[] {
  const brand = s.brands.find((b) => b.id === enq.brandId);
  const set = new Set(brand?.domains ?? []);
  for (const p of participants(s, enq)) if (!isFreemail(s, p.email)) set.add(domainOf(p.email));
  return [...set];
}

export const artistOf = (s: State, enq: Enquiry) => s.artists.find((a) => a.id === enq.artistId);
export const brandOf = (s: State, enq: Enquiry) => s.brands.find((b) => b.id === enq.brandId);

export function rateTotal(artist: Artist | undefined, pkg: PackageItem[]) {
  if (!artist) return 0;
  return pkg.reduce((sum, p) => sum + p.qty * (artist.rateCard.find((r) => r.item === p.item)?.price ?? 0), 0);
}

export const packageLabel = (pkg: PackageItem[]) =>
  pkg
    .map((p, i) => {
      const name = i > 0 && p.item.startsWith('Instagram ') ? p.item.replace('Instagram ', '') : p.item;
      const plural = p.qty > 1 ? (name.endsWith('y') ? `${name.slice(0, -1)}ies` : `${name}s`) : name;
      return `${p.qty}x ${plural}`;
    })
    .join(' · ');

export const sortedEnquiries = (s: State) => [...s.enquiries].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export const pendingLinksFor = (s: State, enquiryId: string) =>
  s.links.filter((l) => l.status === 'pending' && (l.enquiryId === enquiryId || (l.cls === 'review' && l.candidates[0]?.enquiryId === enquiryId)));
