import type { Addr } from '../types';

const STOP = new Set(
  `the and for with you your our are this that from have has was were will would can could about into just been also but not
   all any its per hi hello dear thanks thank regards best team please let know more here there what when which who how out
   get got some like look looking forward hope well doing sure okay great love we're i'm it's i've cheers`.split(/\s+/),
);

export const domainOf = (email: string) => (email.split('@')[1] ?? '').toLowerCase().trim();

/** Strip Re:/Fwd:/[EXT] prefixes so "Re: Fwd: X" and "X" compare equal. */
export const normSubject = (s: string) => s.replace(/^(\s*(re|fwd?|fw|aw)\s*:\s*|\s*\[[^\]]*\]\s*)+/i, '').trim();

export function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

export function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let i = 0;
  a.forEach((x) => b.has(x) && i++);
  return i / (a.size + b.size - i);
}

/** Share of `q` that appears in `b`: how much of a quoted block we have seen before. */
export function containment(q: Set<string>, b: Set<string>) {
  if (!q.size) return 0;
  let i = 0;
  q.forEach((x) => b.has(x) && i++);
  return i / q.size;
}

/** Separate the new text of a reply from the quoted history below it. */
export function splitQuoted(body: string): { fresh: string; quoted: string } {
  const lines = body.split('\n');
  const cut = lines.findIndex((l) => /^\s*On\b.{3,200}\bwrote:\s*$/i.test(l) || /^\s*>/.test(l));
  if (cut === -1) return { fresh: body.trim(), quoted: '' };
  return {
    fresh: lines.slice(0, cut).join('\n').trim(),
    quoted: lines
      .slice(cut)
      .map((l) => l.replace(/^\s*>\s?/, ''))
      .join('\n')
      .trim(),
  };
}

export function parseForward(body: string): { from?: Addr; subject?: string; content: string; note: string } | null {
  const m = body.match(/-{2,}\s*Forwarded message\s*-{2,}/i);
  if (!m || m.index === undefined) return null;
  const note = body.slice(0, m.index).trim();
  const rest = body.slice(m.index + m[0].length);
  const fm = rest.match(/^\s*From:\s*(.*?)\s*<([^>]+)>/im);
  const sm = rest.match(/^\s*Subject:\s*(.+)$/im);
  const content = rest.replace(/^(\s*(From|Date|Subject|To|Cc):.*\n)+/im, '').trim();
  return {
    from: fm ? { name: fm[1].replace(/"/g, '').trim(), email: fm[2].trim().toLowerCase() } : undefined,
    subject: sm?.[1].trim(),
    content,
    note,
  };
}

/** ₹1,77,000 · Rs 177000 · INR 1.77 lakh · 9.4L → rupees. */
export function parseAmounts(text: string): number[] {
  const out: number[] = [];
  const re = /(?:₹|\brs\.?|\binr)\s*([\d,]+(?:\.\d+)?)\s*(lakhs?|lacs?|l|k|cr|crore)?\b|\b(\d+(?:\.\d+)?)\s*(lakhs?|lacs?|l|cr)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const num = parseFloat((m[1] ?? m[3]).replace(/,/g, ''));
    const unit = (m[2] ?? m[4] ?? '').toLowerCase();
    const mult = unit.startsWith('l') ? 1e5 : unit === 'k' ? 1e3 : unit.startsWith('cr') ? 1e7 : 1;
    const v = Math.round(num * mult);
    if (v >= 1000) out.push(v);
  }
  return out;
}

export function deliverables(text: string): string[] {
  const s = text.toLowerCase();
  const out: string[] = [];
  if (/\breels?\b/.test(s)) out.push('reel');
  if (/\b(posts?|static)\b/.test(s)) out.push('post');
  if (/\bstor(y|ies)\b/.test(s)) out.push('story');
  if (/\b(live set|gig|concert|headline|performance)\b/.test(s)) out.push('live');
  return out;
}

export const itemToDeliverable = (item: string) => deliverables(item)[0] ?? item.toLowerCase();

export function phones(text: string): string[] {
  const out = new Set<string>();
  const re = /(?:\+?91[\s-]?)?\b([6-9]\d{4}[\s-]?\d{5})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.add(m[1].replace(/\D/g, ''));
  return [...out];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const mentions = (text: string, term: string) =>
  new RegExp(`(^|[^a-z0-9])${esc(term.toLowerCase())}([^a-z0-9]|$)`).test(text.toLowerCase());

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

/** Allowed typos per word: none for short words (too risky), 1 for 5–7 letters, 2 for 8+. */
const tolerance = (w: string) => (w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0);

/**
 * Exact mention, or a close misspelling of every word of the term in sequence
 * ("Prateik Kuhaad" ≈ "Prateek Kuhad"). Returns the matched text, or null.
 */
export function fuzzyMention(text: string, term: string): string | null {
  if (mentions(text, term)) return term;
  const tw = term.toLowerCase().split(/\s+/);
  if (tw.every((w) => tolerance(w) === 0)) return null;
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  for (let i = 0; i + tw.length <= words.length; i++) {
    const window = words.slice(i, i + tw.length);
    if (window.every((w, k) => levenshtein(w, tw[k]!) <= tolerance(tw[k]!) && w[0] === tw[k]![0])) return window.join(' ');
  }
  return null;
}

export const AUTO_REPLY_SUBJECT = /^\s*(automatic reply|auto[- ]?reply|autoreply|out of (the )?office|ooo\b|away:)/i;
export const AUTO_REPLY_BODY = /\b(i am|i'm|i will be) (currently )?(out of (the )?office|on leave|away)|limited access to email/i;

/**
 * Mail that is not a business enquiry: fan mail, greetings, "when is the next show". It never creates or joins an
 * enquiry. Business wording (or any ₹ amount) always wins, so "huge fan, can he perform at our wedding?" is business.
 */
export const FAN_MAIL =
  /\b(huge|big|biggest|die[- ]?hard|long[- ]?time|true) fan\b|\bfan of\b|\b(love|loved|adore|obsessed with) (your|his|her|their) (music|songs?|voice|work|albums?|shows?|concerts?|gigs?|lyrics)\b|\b(your|his|her|their) (music|songs?|lyrics) (got|helped|means?|makes?|made|saved)\b|\b(next|upcoming|new) (show|concert|gig|tour|album|single|song|release)s?\b|\bwhen (is|are) (the|his|her|their|your) next\b|\btickets?\b|\bmeet[- ]and[- ]greet\b|\bautograph|\bselfie\b|\bplease (come|visit|perform) (to|in) [A-Z]/i;
export const GREETING =
  /\b(happy|merry|warm|joyous) (birthday|bday|diwali|holi|eid|new year|christmas|xmas|navratri|pongal|onam|lohri|dussehra|durga puja|ganesh chaturthi|raksha bandhan|independence day|holidays|greetings|wishes)\b|\bseason'?s greetings\b|\bwishing (you|him|her|them|the (whole )?team)\b|\bcongratulations\b|\bcongrats\b|\bthank you for (the|your) (music|show|concert|songs?|performance|gig)\b/i;
export const BUSINESS =
  /\b(collab\w*|campaign|brand(ed|s)?|sponsor\w*|partner(ship)?s?|budget|fees?|rate ?card|quote|quotation|pricing|commercials?|deliverables?|endorse\w*|ambassador|book(ing)?|hire|perform(ance)? (at|for)|(our|my) (event|wedding|sangeet|reception|college|fest|festival|company|offsite|launch|conference|party|corporate)|private event|corporate|invoice|purchase order|contract|agreement|payment|usage rights|whitelisting|shoot|brief|proposal|availability|line-?up|headline|retainer|licen[cs]\w*|sync)\b|\b\d+\s*x\s*(reels?|posts?|stor(y|ies))\b|\bPO[- ]?\d/i;

export function nonBusinessKind(text: string, amounts: number): 'fan' | 'greeting' | null {
  if (amounts > 0 || BUSINESS.test(text)) return null;
  if (FAN_MAIL.test(text)) return 'fan';
  if (GREETING.test(text)) return 'greeting';
  return null;
}

export const PAYMENT_CHANGE = /\b(bank (details|account)|account number|ifsc|change (of|in|to) (our )?(bank|account)|new (bank )?account|updated? (bank|payment) details)\b/i;

/** "Himanshu Pathak" ≈ "H. Pathak" ≈ "Himanshu P" — same first name + same surname initial, or same surname + same first initial. */
export function similarName(a: string, b: string): boolean {
  const pa = a.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const pb = b.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (pa.length < 2 || pb.length < 2) return false;
  const [fa, la] = [pa[0]!, pa.at(-1)!];
  const [fb, lb] = [pb[0]!, pb.at(-1)!];
  if (fa === fb && la === lb) return false; // identical names are handled separately
  const firstOk = fa === fb || (fa.length === 1 && fb.startsWith(fa)) || (fb.length === 1 && fa.startsWith(fb));
  const lastOk = la === lb || (la.length === 1 && lb.startsWith(la)) || (lb.length === 1 && la.startsWith(lb));
  return firstOk && lastOk && (fa.length > 1 || la.length > 1) && (fb.length > 1 || lb.length > 1);
}

export const NEW_INTENT =
  /\b(new (campaign|brief|project|collab\w*)|separate (campaign|project|brief)|another (campaign|project|brief)|different (campaign|project|brief))\b/i;

/** "14th February", "2 Mar" → "14 feb", "2 mar". Day-month dates as people write them in email. */
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE_RE = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS})\\b`, 'gi');
const normDate = (d: string, m: string) => `${parseInt(d, 10)} ${m.slice(0, 3).toLowerCase()}`;
export const datesIn = (text: string) => [...text.matchAll(DATE_RE)].map((m) => normDate(m[1]!, m[2]!));

/** "Following up", "as discussed", "chasing", "any update" — the sender says this continues something earlier. */
export const FOLLOW_UP =
  /\b(following up|follow(?:ing)?[- ]up on|as discussed|as per (?:my|our) (?:earlier |previous |last )?(?:mail|email|conversation|call)|my (?:earlier|previous|last) (?:mail|email|message)|circling back|chasing|gentle reminder|didn'?t hear back|haven'?t heard back|any update|re:? my (?:earlier |previous )?(?:mail|email))\b/i;

/** Reference numbers people quote: PO-77812, INV/2026/0042, REF#1043. Upper-case prefix + digits. */
export const refCodes = (text: string) => [...new Set((text.match(/\b[A-Z]{2,6}[-\/#]?(?:\d{4}[-\/])?\d{3,}\b/g) ?? []).map((c) => c.toUpperCase()))];

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The calendar days an email was sent on, as people would write them: UTC and India time (they differ near midnight). */
export function sentDays(iso: string): string[] {
  const t = Date.parse(iso);
  return [...new Set([0, 5.5 * 3600e3].map((off) => { const d = new Date(t + off); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; }))];
}

/** How a person would write an email's date: "4th Dec" / "04/12". */
export const writeDay = (iso: string, numeric = false) => {
  const d = new Date(Date.parse(iso) + 5.5 * 3600e3);
  const day = d.getUTCDate();
  if (numeric) return `${String(day).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const sfx = day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th';
  return `${day}${sfx} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()]}`;
};

/** Dates that refer to an EARLIER EMAIL ("my mail dated 03/12", "email of 4th Dec"), not event dates. */
export function mailDateRefs(text: string): string[] {
  const out: string[] = [];
  const cue = /(mail|email|message|note|wrote|sent|letter|dated)[^.\n]{0,40}$/i;
  const word = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS})\\b`, 'gi');
  for (const m of text.matchAll(word)) if (cue.test(text.slice(Math.max(0, m.index! - 60), m.index))) out.push(normDate(m[1]!, m[2]!));
  for (const m of text.matchAll(/\b(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/g)) {
    const d = +m[1]!, mo = +m[2]!;
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && cue.test(text.slice(Math.max(0, m.index! - 60), m.index))) out.push(`${d} ${MON[mo - 1]}`);
  }
  return [...new Set(out)];
}
