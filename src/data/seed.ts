import type { Addr, Artist, Brand, Email, Enquiry, EnquiryStatus, InboundInput, MailThread, PackageItem, State } from '../types';
import { domainOf } from '../engine/text';
import { ingest, resolveLink } from '../engine/ingest';

const DAY = 86_400_000;
export const ME: Addr = { name: 'Abhishek Oswal', email: 'abhishek@oml.in' };

export const ARTISTS: Artist[] = [
  {
    id: 'prateek', name: 'Prateek Kuhad', aliases: ['prateek', 'kuhad'], inboxes: ['prateek@oml.in', 'bookings.prateek@oml.in'], handles: ['@prateekkuhad'], songs: ['Cold/Mess', 'Kasoor', 'Tum Jab Paas'], agency: 'OML', floor: 185000, hue: 22,
    rateCard: [{ item: 'Instagram Reel', price: 80000 }, { item: 'Post', price: 70000 }, { item: 'Story', price: 25000 }, { item: 'Live Set', price: 900000 }],
  },
  {
    id: 'ritviz', name: 'Ritviz', aliases: [], inboxes: ['ritviz@oml.in'], handles: ['@ritviz'], songs: ['Udd Gaye', 'Liggi', 'Sathi'], agency: 'OML', floor: 400000, hue: 205,
    rateCard: [{ item: 'Instagram Reel', price: 150000 }, { item: 'Post', price: 100000 }, { item: 'Story', price: 40000 }, { item: 'Live Set', price: 850000 }],
  },
  {
    id: 'wcmt', name: 'When Chai Met Toast', aliases: ['wcmt', 'chai met toast'], inboxes: ['wcmt@oml.in'], handles: ['@whenchaimettoast'], songs: ['Joy of Little Things', 'Ocean Tide'], agency: 'OML', floor: 200000, hue: 140,
    rateCard: [{ item: 'Instagram Reel', price: 90000 }, { item: 'Post', price: 60000 }, { item: 'Story', price: 30000 }, { item: 'Live Set', price: 700000 }],
  },
  {
    id: 'anuv', name: 'Anuv Jain', aliases: ['anuv'], inboxes: ['anuv@oml.in'], handles: ['@anuvjain'], songs: ['Baarishein', 'Alag Aasmaan', 'Husn'], agency: 'OML', floor: 300000, hue: 280,
    rateCard: [{ item: 'Instagram Reel', price: 140000 }, { item: 'Post', price: 90000 }, { item: 'Story', price: 35000 }, { item: 'Live Set', price: 800000 }],
  },
];

export const BRANDS: Brand[] = [
  { id: 'nike', name: 'Nike India', short: 'Nike', domains: ['nikeindia.com', 'nike.com'], aliases: ['nike'], color: '#79c07d' },
  { id: 'spotify', name: 'Spotify India', short: 'Spotify', domains: ['spotify.com'], aliases: ['spotify'], color: '#1db954' },
  { id: 'boat', name: 'boAt', short: 'boAt', domains: ['boat-lifestyle.com'], aliases: ['boat'], color: '#e3342f' },
  { id: 'puma', name: 'PUMA India', short: 'PUMA', domains: ['puma.com'], aliases: ['puma'], color: '#444' },
  { id: 'zomato', name: 'Zomato', short: 'Zomato', domains: ['zomato.com'], aliases: ['zomato'], color: '#e23744' },
  { id: 'redbull', name: 'Red Bull India', short: 'Red Bull', domains: ['redbull.com'], aliases: ['red bull', 'redbull'], color: '#1e3a8a' },
  { id: 'bacardi', name: 'Bacardi NH7', short: 'Bacardi', domains: ['bacardi.com'], aliases: ['bacardi', 'nh7'], color: '#9a3412' },
  { id: 'lenskart', name: 'Lenskart', short: 'Lenskart', domains: ['lenskart.com'], aliases: ['lenskart'], color: '#0ea5e9' },
  { id: 'adidas', name: 'adidas India', short: 'adidas', domains: ['adidas.co.in', 'adidas.com'], aliases: ['adidas'], color: '#111827' },
];

interface EmailSpec { id: string; dir: 'in' | 'out'; ago: number; body: string }
interface EnqSpec {
  id: string;
  artistId: string;
  /** null for a private booking (wedding, party) that comes from a person, not a company. */
  brandId: string | null;
  brandName?: string;
  title?: string;
  contact: Addr & { phone?: string };
  timeline: string;
  status: EnquiryStatus;
  tags: string[];
  pkg: PackageItem[];
  thread: { id: string; subject: string; emails: EmailSpec[] };
  offers: { by: 'brand' | 'artist'; amount: number; emailId: string }[];
}

const SPECS: EnqSpec[] = [
  {
    id: 'e1', artistId: 'prateek', brandId: 'nike', timeline: '3rd July - 5th August', status: 'negotiation', tags: ['Brand Opportunity', 'Outreach'],
    contact: { name: 'Himanshu Pathak', email: 'himanshu@nikeindia.com', phone: '9766135517' },
    pkg: [{ item: 'Instagram Reel', qty: 2 }, { item: 'Post', qty: 1 }],
    thread: {
      id: 't1', subject: 'Collaboration Interest Nike X Prateek Kuhad',
      emails: [
        { id: 'm1-1', dir: 'in', ago: 2.9, body: `Hi Abhishek Oswal,\n\nHope you're doing well! I'm Himanshu Pathak, part of the Brand Partnerships team at Nike India. We're putting together our "Run Your City" monsoon campaign and Prateek Kuhad's music feels like the perfect fit.\n\nWe'd love to collaborate on 2x Instagram Reels and 1x Post, live between 3rd July and 5th August. Our budget for the package is ₹1,50,000.\n\nWould love to hear your thoughts.\n\nBest,\nHimanshu Pathak\nBrand Partnerships, Nike India\n+91 97661 35517` },
        { id: 'm1-2', dir: 'out', ago: 2.75, body: `Hi Himanshu,\n\nThanks for reaching out — and genuinely glad the interest is coming from Nike. It's a brand Prateek has always admired.\n\nFor 2x Reels and 1x Post, Prateek's rate card is ₹2,30,000. Given the fit, we're happy to do this at ₹2,07,000 — a 10% discount.\n\nLet me know how that sits with your team.\n\nBest,\nAbhishek Oswal\nOML` },
        { id: 'm1-3', dir: 'in', ago: 1.95, body: `Hi Abhishek Oswal,\n\nThank you for the quick turnaround and for being direct — I appreciate it. I hear you on the rate card, but our campaign budget is fairly locked. The best we can do is ₹1,77,000 for the same scope.\n\nLet me know if that works.\n\nBest,\nHimanshu` },
        { id: 'm1-4', dir: 'out', ago: 1.8, body: `Hi Himanshu,\n\nAppreciate you laying that out clearly — it makes the conversation easier. I've spoken to Prateek; he's keen on the campaign. Let me come back to you with a final number by tomorrow.\n\nBest,\nAbhishek` },
      ],
    },
    offers: [{ by: 'brand', amount: 150000, emailId: 'm1-1' }, { by: 'artist', amount: 207000, emailId: 'm1-2' }, { by: 'brand', amount: 177000, emailId: 'm1-3' }],
  },
  {
    id: 'e2', artistId: 'ritviz', brandId: 'nike', timeline: '14th - 16th March', status: 'accepted', tags: ['Brand Opportunity', 'Live'],
    contact: { name: 'Arjun Rao', email: 'arjun.rao@nikeindia.com' },
    pkg: [{ item: 'Live Set', qty: 1 }, { item: 'Instagram Reel', qty: 1 }],
    thread: {
      id: 't2', subject: 'Nike Air Max Day — Ritviz live set',
      emails: [
        { id: 'm2-1', dir: 'in', ago: 42, body: `Hi Abhishek,\n\nArjun from Nike India here. We'd love Ritviz to headline our Air Max Day block party in Mumbai — one 45-minute live set plus 1x Reel. Budget is ₹9,00,000 all-in.\n\nBest,\nArjun Rao\nNike India` },
        { id: 'm2-2', dir: 'out', ago: 41.5, body: `Hi Arjun,\n\nRitviz is in. For the live set plus a Reel we'd be at ₹9,80,000.\n\nBest,\nAbhishek` },
        { id: 'm2-3', dir: 'in', ago: 40.2, body: `Hi Abhishek,\n\nWe can close at ₹9,40,000 — confirming on our side.\n\nArjun` },
        { id: 'm2-4', dir: 'out', ago: 40, body: `Done — ₹9,40,000 it is. Sending the contract over today.\n\nAbhishek` },
      ],
    },
    offers: [{ by: 'brand', amount: 900000, emailId: 'm2-1' }, { by: 'artist', amount: 980000, emailId: 'm2-2' }, { by: 'brand', amount: 940000, emailId: 'm2-3' }],
  },
  {
    id: 'e3', artistId: 'anuv', brandId: 'spotify', timeline: 'Late January', status: 'new', tags: ['Brand Opportunity'],
    contact: { name: 'Tanya Kapoor', email: 'tanya.kapoor@spotify.com' },
    pkg: [{ item: 'Instagram Reel', qty: 2 }, { item: 'Post', qty: 1 }],
    thread: {
      id: 't3', subject: 'Spotify Singles session — Anuv Jain',
      emails: [
        { id: 'm3-1', dir: 'in', ago: 5, body: `Hi Abhishek,\n\nI lead artist partnerships at Spotify India. We're recording a Spotify Singles session in Bengaluru and would love Anuv Jain on it — two tracks plus 2x Reels and 1x Post for promotion. We have ₹3,00,000 earmarked.\n\nCould you share availability for late January?\n\nThanks,\nTanya Kapoor\nSpotify India` },
      ],
    },
    offers: [{ by: 'brand', amount: 300000, emailId: 'm3-1' }],
  },
  {
    id: 'e4', artistId: 'ritviz', brandId: 'boat', timeline: '1st - 20th February', status: 'negotiation', tags: ['Brand Opportunity'],
    contact: { name: 'Kunal Shah', email: 'kunal@boat-lifestyle.com' },
    pkg: [{ item: 'Instagram Reel', qty: 3 }],
    thread: {
      id: 't4', subject: 'boAt Rockerz launch x Ritviz',
      emails: [
        { id: 'm4-1', dir: 'in', ago: 12, body: `Hey Abhishek,\n\nKunal from boAt. We're launching the new Rockerz line and want Ritviz on 3x Reels. Budget is ₹4,50,000.\n\nKunal Shah\nboAt` },
        { id: 'm4-2', dir: 'out', ago: 11.5, body: `Hi Kunal,\n\nLove the product. For 3x Reels Ritviz would be at ₹4,50,000 only with 30-day usage; for 90-day usage we're at ₹5,40,000.\n\nAbhishek` },
      ],
    },
    offers: [{ by: 'brand', amount: 450000, emailId: 'm4-1' }, { by: 'artist', amount: 540000, emailId: 'm4-2' }],
  },
  {
    id: 'e5', artistId: 'wcmt', brandId: 'puma', timeline: 'Mid January', status: 'new', tags: ['Brand Opportunity'],
    contact: { name: 'Sara Thomas', email: 'sara.thomas@puma.com' },
    pkg: [{ item: 'Instagram Reel', qty: 1 }, { item: 'Story', qty: 2 }],
    thread: {
      id: 't5', subject: 'PUMA x When Chai Met Toast — Bengaluru run club',
      emails: [
        { id: 'm5-1', dir: 'in', ago: 20, body: `Hi Abhishek,\n\nSara from PUMA. We're launching a Bengaluru run club and would love When Chai Met Toast for 1x Reel and 2x Stories. We're thinking ₹2,20,000.\n\nSara Thomas\nPUMA India` },
      ],
    },
    offers: [{ by: 'brand', amount: 220000, emailId: 'm5-1' }],
  },
  {
    id: 'e6', artistId: 'prateek', brandId: 'zomato', timeline: 'October', status: 'rejected', tags: ['Brand Opportunity'],
    contact: { name: 'Ishaan Gupta', email: 'ishaan@zomato.com' },
    pkg: [{ item: 'Live Set', qty: 1 }],
    thread: {
      id: 't6', subject: 'Zomato Feeding India concert — Prateek Kuhad',
      emails: [
        { id: 'm6-1', dir: 'in', ago: 72, body: `Hi Abhishek,\n\nWould Prateek Kuhad perform at our Feeding India fundraiser in October? We can offer ₹6,00,000.\n\nIshaan Gupta\nZomato` },
        { id: 'm6-2', dir: 'out', ago: 71, body: `Hi Ishaan,\n\nThank you for thinking of Prateek — unfortunately the dates clash with his tour, so we'll have to pass this time.\n\nAbhishek` },
      ],
    },
    offers: [{ by: 'brand', amount: 600000, emailId: 'm6-1' }],
  },
  {
    id: 'e7', artistId: 'ritviz', brandId: 'redbull', timeline: 'April', status: 'negotiation', tags: ['Brand Opportunity'],
    contact: { name: "Maya D'Souza", email: 'maya.dsouza@redbull.com' },
    pkg: [{ item: 'Instagram Reel', qty: 2 }, { item: 'Story', qty: 3 }],
    thread: {
      id: 't7', subject: 'Red Bull Jukebox — Ritviz',
      emails: [
        { id: 'm7-1', dir: 'in', ago: 8, body: `Hi Abhishek,\n\nMaya from Red Bull. Jukebox is back and we'd love Ritviz — 2x Reels and 3x Stories. Budget ₹6,00,000.\n\nMaya` },
        { id: 'm7-2', dir: 'out', ago: 7.6, body: `Hi Maya,\n\nRitviz loves Jukebox. We'd be at ₹7,20,000 for that scope.\n\nAbhishek` },
        { id: 'm7-3', dir: 'in', ago: 7, body: `Could we meet at ₹6,50,000?\n\nMaya` },
      ],
    },
    offers: [{ by: 'brand', amount: 600000, emailId: 'm7-1' }, { by: 'artist', amount: 720000, emailId: 'm7-2' }, { by: 'brand', amount: 650000, emailId: 'm7-3' }],
  },
  {
    id: 'e8', artistId: 'anuv', brandId: 'bacardi', timeline: 'December', status: 'new', tags: ['Live'],
    contact: { name: 'Rohan Bhatia', email: 'rohan@bacardi.com' },
    pkg: [{ item: 'Live Set', qty: 1 }],
    thread: {
      id: 't8', subject: 'NH7 Weekender — Anuv Jain set',
      emails: [
        { id: 'm8-1', dir: 'in', ago: 30, body: `Hi Abhishek,\n\nWe'd like Anuv Jain for a sunset set at NH7 Weekender Pune. Offer is ₹8,00,000.\n\nRohan Bhatia\nBacardi NH7` },
      ],
    },
    offers: [{ by: 'brand', amount: 800000, emailId: 'm8-1' }],
  },
  {
    // The long-thread case: 10 emails in ONE thread over ~3 weeks. New-thread scenarios build on this history.
    id: 'e9', artistId: 'anuv', brandId: 'adidas', timeline: '18th January shoot · Feb campaign', status: 'negotiation', tags: ['Brand Opportunity'],
    contact: { name: 'Karan Malhotra', email: 'karan.malhotra@adidas.co.in', phone: '9820456781' },
    pkg: [{ item: 'Instagram Reel', qty: 3 }, { item: 'Story', qty: 2 }],
    thread: {
      id: 't9', subject: 'adidas Originals x Anuv Jain — Superstar Sessions',
      emails: [
        { id: 'm9-1', dir: 'in', ago: 24, body: `Hi Abhishek,\n\nKaran here from adidas Originals India. We're launching "Superstar Sessions", a series of stripped-back performances shot at our Bandra studio, and Anuv Jain is our first choice to open it.\n\nWe're looking at 3x Reels and 2x Stories. Our budget is ₹3,50,000.\n\nBest,\nKaran Malhotra\nBrand Marketing, adidas India\n+91 98204 56781` },
        { id: 'm9-2', dir: 'out', ago: 23.6, body: `Hi Karan,\n\nLove the concept. For 3x Reels and 2x Stories, Anuv's rate card is ₹4,90,000. Because Superstar Sessions is such a good fit, we can do it at ₹4,40,000.\n\nBest,\nAbhishek` },
        { id: 'm9-3', dir: 'in', ago: 22, body: `Hi Abhishek,\n\nThat's above what we have. Could we land at ₹3,80,000? Also, can all three Reels be shot in a single day at the Bandra studio to keep production tight?\n\nKaran` },
        { id: 'm9-4', dir: 'out', ago: 21.5, body: `Hi Karan,\n\nA one-day shoot at Bandra works. Our quote includes 3 months of organic usage. We can come down to ₹4,20,000.\n\nAbhishek` },
        { id: 'm9-5', dir: 'in', ago: 19, body: `Hi Abhishek,\n\nOur media team needs 6 months of paid usage for Superstar Sessions so we can run the Reels as ads. Could you do ₹4,00,000 including 6 months paid usage?\n\nKaran` },
        { id: 'm9-6', dir: 'out', ago: 18.5, body: `Hi Karan,\n\nPaid usage is normally +20%, but we'll meet you partway: ₹4,30,000 including 6 months of paid usage.\n\nAbhishek` },
        { id: 'm9-7', dir: 'in', ago: 15, body: `Hi Abhishek,\n\nThe brand team can stretch to ₹4,15,000 if we also get 30 days of whitelisting on Anuv's handle. We'd also need moodboard approval before the shoot.\n\nKaran` },
        { id: 'm9-8', dir: 'out', ago: 14, body: `Hi Karan,\n\n30-day whitelisting is fine, and so is moodboard approval. Let's settle at ₹4,20,000 for everything: 3 Reels, 2 Stories, 6 months paid usage and 30 days whitelisting.\n\nAbhishek` },
        { id: 'm9-9', dir: 'in', ago: 9, body: `Hi Abhishek,\n\nFinance is reviewing the ₹4,20,000 package. They're in a year-end freeze, so it may take a couple of weeks. Can we tentatively hold 18th January for the Bandra shoot?\n\nKaran` },
        { id: 'm9-10', dir: 'out', ago: 8.5, body: `Hi Karan,\n\nHolding 18th January at Bandra for now. Waiting on finance's confirmation.\n\nAbhishek` },
      ],
    },
    offers: [
      { by: 'brand', amount: 350000, emailId: 'm9-1' }, { by: 'artist', amount: 440000, emailId: 'm9-2' },
      { by: 'brand', amount: 380000, emailId: 'm9-3' }, { by: 'artist', amount: 420000, emailId: 'm9-4' },
      { by: 'brand', amount: 400000, emailId: 'm9-5' }, { by: 'artist', amount: 430000, emailId: 'm9-6' },
      { by: 'brand', amount: 415000, emailId: 'm9-7' }, { by: 'artist', amount: 420000, emailId: 'm9-8' },
    ],
  },
  {
    // A private booking started from a personal address: no company domain anywhere in this conversation.
    id: 'e10', artistId: 'ritviz', brandId: null, brandName: 'Malhotra family', title: 'Private Event · Malhotra Wedding X Ritviz',
    timeline: '14th February · Udaipur', status: 'negotiation', tags: ['Private Event'],
    contact: { name: 'Rohit Malhotra', email: 'rohit.malhotra.events@gmail.com', phone: '9811122334' },
    pkg: [{ item: 'Live Set', qty: 1 }],
    thread: {
      id: 't10', subject: 'Ritviz for our wedding sangeet — Udaipur, 14 Feb',
      emails: [
        { id: 'm10-1', dir: 'in', ago: 9, body: `Hi Abhishek,\n\nI'm Rohit Malhotra. My sister Ananya is getting married at The Leela Palace, Udaipur, and we'd love Ritviz to perform a 60-minute set at the sangeet on 14th February. Our budget is ₹12,00,000.\n\nRohit Malhotra\n+91 98111 22334` },
        { id: 'm10-2', dir: 'out', ago: 8.5, body: `Hi Rohit,\n\nCongratulations to Ananya! Ritviz is free on 14th February. For a 60-minute private set in Udaipur we'd be at ₹15,00,000, plus travel and stay for a team of 8.\n\nAbhishek` },
        { id: 'm10-3', dir: 'in', ago: 7, body: `Hi Abhishek,\n\nCould we do ₹13,50,000 all-in? We'll cover travel and stay for the team separately.\n\nRohit` },
      ],
    },
    offers: [{ by: 'brand', amount: 1200000, emailId: 'm10-1' }, { by: 'artist', amount: 1500000, emailId: 'm10-2' }, { by: 'brand', amount: 1350000, emailId: 'm10-3' }],
  },
];

export function seed(base: number = Date.now()): State {
  const enquiries: Enquiry[] = [];
  const threads: MailThread[] = [];
  const emails: Email[] = [];
  const at = (ago: number) => new Date(base - ago * DAY).toISOString();

  for (const sp of SPECS) {
    const brand = BRANDS.find((b) => b.id === sp.brandId);
    const artist = ARTISTS.find((a) => a.id === sp.artistId)!;
    const t = sp.thread;
    threads.push({ id: t.id, subject: t.subject, enquiryId: sp.id, createdAt: at(t.emails[0].ago) });
    const msgIds: string[] = [];
    t.emails.forEach((e, i) => {
      const from = e.dir === 'in' ? sp.contact : ME;
      const messageId = `<${e.id}@${domainOf(from.email)}>`;
      emails.push({
        id: e.id,
        messageId,
        inReplyTo: msgIds.at(-1),
        references: [...msgIds],
        mailThreadId: t.id,
        from: { name: from.name, email: from.email },
        to: [e.dir === 'in' ? ME : { name: sp.contact.name, email: sp.contact.email }],
        cc: [],
        subject: i === 0 ? t.subject : `Re: ${t.subject}`,
        body: e.body,
        date: at(e.ago),
        direction: e.dir === 'in' ? 'inbound' : 'outbound',
      });
      msgIds.push(messageId);
    });
    const dateOf = (id: string) => emails.find((x) => x.id === id)!.date;
    enquiries.push({
      id: sp.id,
      title: sp.title ?? `Collaboration Interest ${brand!.short} X ${artist.name}`,
      artistId: sp.artistId,
      brandId: sp.brandId,
      brandName: sp.brandName ?? brand!.name,
      agency: 'OML',
      contact: sp.contact,
      timeline: sp.timeline,
      status: sp.status,
      tags: sp.tags,
      package: sp.pkg,
      offers: sp.offers.map((o, i) => ({ id: `${sp.id}-o${i}`, ...o, date: dateOf(o.emailId) })),
      createdAt: at(t.emails[0].ago),
      updatedAt: at(t.emails.at(-1)!.ago),
      notes: '',
    });
  }

  const state: State = {
    version: 1,
    artists: structuredClone(ARTISTS),
    brands: structuredClone(BRANDS),
    enquiries,
    threads,
    emails,
    links: [],
    settings: {
      internalDomains: ['oml.in'],
      team: [ME, { name: 'Megha Rao', email: 'megha@oml.in' }],
      freemailDomains: ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'proton.me', 'rediffmail.com'],
      autoLinkThreshold: 0.62,
      reviewThreshold: 0.35,
      minMargin: 0.15,
      me: ME,
    },
  };

  // History: brands that already started a second thread on an existing deal, filed and confirmed by a human.
  // These run through the real ingest + resolve path, so their dividers, provenance and offers are genuine.
  for (const h of HISTORY) {
    const { link } = ingest(state, { ...h.input, to: [ME], date: at(h.ago) }, 'inbound');
    if (link && link.status === 'pending') {
      resolveLink(state, link.id, { type: 'link', enquiryId: h.enquiryId });
      link.resolution!.at = at(h.ago - 0.05);
    }
  }
  return state;
}

const HISTORY: { enquiryId: string; ago: number; input: Omit<InboundInput, 'to' | 'date'> }[] = [
  {
    enquiryId: 'e2',
    ago: 35,
    input: {
      from: { name: 'Nike Accounts Payable', email: 'ap.india@nikeindia.com' },
      subject: 'Invoice — Air Max Day block party',
      body: `Hello Abhishek,\n\nPlease raise the invoice for Ritviz's Air Max Day live set (₹9,40,000 as agreed with Arjun) against PO-77812, addressed to Nike India Pvt Ltd, Bengaluru.\n\nRegards,\nAccounts Payable, Nike India`,
    },
  },
  {
    enquiryId: 'e4',
    ago: 10,
    input: {
      from: { name: 'Neha Kapoor', email: 'neha.k@boat-lifestyle.com' },
      subject: 'Rockerz — usage terms',
      body: `Hi Abhishek,\n\nI'm on Kunal's team at boAt. For Ritviz's 3x Reels we'd go with the 90-day usage option. Could you hold ₹5,00,000?\n\nNeha Kapoor\nboAt`,
    },
  },
  {
    enquiryId: 'e7',
    ago: 6,
    input: {
      from: { name: "Maya D'Souza", email: 'maya.dsouza@redbull.com' },
      subject: 'Jukebox tech rider',
      body: `Hi Abhishek,\n\nNew mail for the production bits: could you send Ritviz's tech rider and backline needs for Jukebox? And are we good on ₹6,50,000?\n\nMaya`,
    },
  },
];
