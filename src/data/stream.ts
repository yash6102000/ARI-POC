import type { Addr } from '../types';
import { ME } from './seed';
import { writeDay } from '../engine/text';

/**
 * A realistic email stream, replayed from an EMPTY inbox. `truth` is the conversation each email really belongs to;
 * the system never sees it. It is only used to grade the result.
 *   'phish' and 'spam' are not enquiries: the right outcome is that they never get attached to one.
 */
export interface StreamItem {
  id: string;
  truth: string;
  dir: 'in' | 'out';
  ago: number;
  from: Addr;
  to?: Addr[];
  cc?: Addr[];
  subject: string;
  body: string;
  /** In-Reply-To: the stream item this replies to (same mail thread). */
  replyTo?: string;
  /** What this item is testing, in plain words. */
  note: string;
}

export const TRUTH_LABEL: Record<string, string> = {
  nike_prateek: 'Nike × Prateek Kuhad',
  nike_ritviz: 'Nike × Ritviz',
  adidas_anuv: 'adidas × Anuv Jain',
  wedding: 'Malhotra wedding (private, Gmail)',
  lenskart: 'Lenskart × Prateek Kuhad',
  spotify: 'Spotify × Anuv Jain',
  redbull: 'Red Bull × Ritviz',
  copods_offsite: 'Copods offsite × Anuv Jain',
  phish: 'Phishing (not an enquiry)',
  spam: 'Spam (not an enquiry)',
};

const HIMANSHU: Addr = { name: 'Himanshu Pathak', email: 'himanshu@nikeindia.com' };
const KARAN: Addr = { name: 'Karan Malhotra', email: 'karan.malhotra@adidas.co.in' };
const ROHIT: Addr = { name: 'Rohit Malhotra', email: 'rohit.malhotra.events@gmail.com' };
const MAYA: Addr = { name: "Maya D'Souza", email: 'maya.dsouza@redbull.com' };
export const YASH: Addr = { name: 'Yash Thakur', email: 'yash.thakur@copods.co' };

export function emailStream(base: number): StreamItem[] {
  const at = (ago: number) => new Date(base - ago * 86_400_000).toISOString();
  return [
    { id: 's1', truth: 'nike_prateek', dir: 'in', ago: 20, from: HIMANSHU, subject: 'Collaboration Interest Nike X Prateek Kuhad', note: 'First email of a brand enquiry',
      body: `Hi Abhishek,\n\nI'm Himanshu Pathak from Brand Partnerships at Nike India. For our "Run Your City" campaign we'd love Prateek Kuhad for 2x Instagram Reels and 1x Post, live between 3rd July and 5th August. Budget: ₹1,50,000.\n\nHimanshu Pathak\nNike India\n+91 97661 35517` },
    { id: 's2', truth: 'nike_prateek', dir: 'out', ago: 19.6, from: ME, to: [HIMANSHU], replyTo: 's1', subject: 'Re: Collaboration Interest Nike X Prateek Kuhad', note: 'Our reply',
      body: `Hi Himanshu,\n\nLovely to hear from Nike. Prateek's rate card for 2x Reels and 1x Post is ₹2,30,000; we can do ₹2,07,000.\n\nAbhishek` },
    { id: 's3', truth: 'nike_ritviz', dir: 'in', ago: 19, from: { name: 'Arjun Rao', email: 'arjun.rao@nikeindia.com' }, subject: 'Nike Air Max Day — Ritviz live set', note: 'Same company, different artist: must be its own enquiry',
      body: `Hi Abhishek,\n\nArjun from Nike India. We'd love Ritviz to headline our Air Max Day block party in Mumbai, one live set plus 1x Reel. Budget ₹9,00,000.\n\nArjun Rao` },
    { id: 's4', truth: 'nike_prateek', dir: 'in', ago: 18, from: HIMANSHU, replyTo: 's2', subject: 'Re: Collaboration Interest Nike X Prateek Kuhad', note: 'Reply in the same thread',
      body: `Hi Abhishek,\n\nOur budget is fairly locked. Best we can do is ₹1,77,000 for the same scope.\n\nHimanshu` },
    { id: 's5', truth: 'adidas_anuv', dir: 'in', ago: 17, from: KARAN, subject: 'adidas Originals x Anuv Jain — Superstar Sessions', note: 'Start of a long thread',
      body: `Hi Abhishek,\n\nKaran from adidas Originals India. "Superstar Sessions" is a series of stripped-back performances at our Bandra studio, and we'd love Anuv Jain to open it: 3x Reels and 2x Stories. Budget ₹3,50,000.\n\nKaran Malhotra\nadidas India` },
    { id: 's6', truth: 'adidas_anuv', dir: 'out', ago: 16.5, from: ME, to: [KARAN], replyTo: 's5', subject: 'Re: adidas Originals x Anuv Jain — Superstar Sessions', note: 'Long thread',
      body: `Hi Karan,\n\nLove it. Anuv's rate card for that scope is ₹4,90,000; we can do ₹4,40,000.\n\nAbhishek` },
    { id: 's7', truth: 'adidas_anuv', dir: 'in', ago: 15, from: KARAN, replyTo: 's6', subject: 'Re: adidas Originals x Anuv Jain — Superstar Sessions', note: 'Long thread',
      body: `Could we land at ₹3,80,000, with all three Reels shot in one day at the Bandra studio?\n\nKaran` },
    { id: 's8', truth: 'adidas_anuv', dir: 'out', ago: 14.5, from: ME, to: [KARAN], replyTo: 's7', subject: 'Re: adidas Originals x Anuv Jain — Superstar Sessions', note: 'Long thread',
      body: `A one-day Bandra shoot works. We can come down to ₹4,20,000 with 3 months of organic usage.\n\nAbhishek` },
    { id: 's9', truth: 'adidas_anuv', dir: 'in', ago: 13, from: KARAN, replyTo: 's8', subject: 'Re: adidas Originals x Anuv Jain — Superstar Sessions', note: 'Long thread',
      body: `We'd need 6 months of paid usage and 30 days of whitelisting. Could you do ₹4,00,000 for that?\n\nKaran` },
    { id: 's10', truth: 'adidas_anuv', dir: 'out', ago: 12.5, from: ME, to: [KARAN], replyTo: 's9', subject: 'Re: adidas Originals x Anuv Jain — Superstar Sessions', note: 'Long thread (6th email)',
      body: `Let's settle at ₹4,20,000 including 6 months paid usage and 30 days whitelisting.\n\nAbhishek` },
    { id: 's11', truth: 'wedding', dir: 'in', ago: 12, from: ROHIT, subject: 'Ritviz for our wedding sangeet — Udaipur, 14 Feb', note: 'Private booking from Gmail (no company at all)',
      body: `Hi Abhishek,\n\nMy sister Ananya is getting married at The Leela Palace, Udaipur, and we'd love Ritviz for a 60-minute set at the sangeet on 14th February. Budget ₹12,00,000.\n\nRohit Malhotra\n+91 98111 22334` },
    { id: 's12', truth: 'wedding', dir: 'out', ago: 11.5, from: ME, to: [ROHIT], replyTo: 's11', subject: 'Re: Ritviz for our wedding sangeet — Udaipur, 14 Feb', note: 'Our reply',
      body: `Hi Rohit,\n\nCongratulations! Ritviz is free on 14th February. For a private 60-minute set we'd be at ₹15,00,000.\n\nAbhishek` },
    { id: 's13', truth: 'lenskart', dir: 'in', ago: 11, from: { name: 'Aditi Sharma', email: 'aditi@lenskart.com' }, subject: 'Lenskart x Prateek Kuhad', note: 'Same artist as Nike × Prateek, different brand: must be separate',
      body: `Hi Abhishek,\n\nWe'd love Prateek Kuhad to front our winter eyewear drop with 2x Reels in January.\n\nAditi Sharma\nLenskart` },
    { id: 's14', truth: 'spotify', dir: 'in', ago: 10, from: { name: 'Tanya Kapoor', email: 'tanya.kapoor@spotify.com' }, subject: 'Spotify Singles session — Anuv Jain', note: 'Another enquiry for Anuv',
      body: `Hi Abhishek,\n\nWe'd love Anuv Jain for a Spotify Singles session in Bengaluru plus 2x Reels. We have ₹3,00,000.\n\nTanya Kapoor\nSpotify India` },
    { id: 's15', truth: 'nike_prateek', dir: 'in', ago: 9, from: HIMANSHU, subject: 'Nike x Prateek — updated shoot dates', note: 'NEW THREAD, same sender',
      body: `Hi Abhishek,\n\nStarting a fresh email as the old one got buried. The shoot for Prateek Kuhad's 2 Reels has moved to 8th–10th July. Still keen to close this week.\n\nHimanshu Pathak\n+91 97661 35517` },
    { id: 's16', truth: 'nike_prateek', dir: 'in', ago: 8, from: YASH, cc: [HIMANSHU], subject: 'Posting plan for the Reels', note: 'NEW THREAD from Yash at copods.co, NOT a Nike domain: linked through Himanshu on Cc, Run Your City, the artist and dates',
      body: `Hi Abhishek,\n\nI'm Yash from Copods, the digital agency running Nike India's Run Your City rollout. Himanshu looped me in. Could you share Prateek's preferences for the 2 Reels? We're planning the first post for 3rd July.\n\nYash Thakur\nCopods` },
    { id: 's17', truth: 'redbull', dir: 'in', ago: 8, from: MAYA, subject: 'Red Bull Jukebox — Ritviz', note: 'Brand enquiry',
      body: `Hi Abhishek,\n\nJukebox is back and we'd love Ritviz for 2x Reels and 3x Stories. Budget ₹6,00,000.\n\nMaya D'Souza\nRed Bull India` },
    { id: 's18', truth: 'adidas_anuv', dir: 'in', ago: 6, from: KARAN, subject: 'PO + call sheet', note: 'NEW THREAD after a long thread, artist never named',
      body: `Hi Abhishek,\n\nNew mail for the paperwork. Finance cleared ₹4,20,000 for the Superstar Sessions package with whitelisting and 6 months paid usage. The Bandra call sheet follows.\n\nKaran` },
    { id: 's19', truth: 'wedding', dir: 'in', ago: 5, from: { name: 'Rohit M', email: 'rohitm.1987@yahoo.com' }, subject: 'Sound check timing', note: 'NEW THREAD, personal → another personal address, artist not named',
      body: `Hi Abhishek,\n\nWriting from my other email. For the sangeet at the Leela, can the sound check be at 4pm? We're fine at ₹13,50,000 all-in.\n\nRohit\n+91 98111 22334` },
    { id: 's20', truth: 'copods_offsite', dir: 'in', ago: 4, from: YASH, subject: 'Anuv Jain for the Copods offsite', note: "Yash's OWN enquiry: same person as on Nike, different conversation: must be separate",
      body: `Hi Abhishek,\n\nThis one is for Copods itself. We'd love Anuv Jain to perform at our annual team offsite in Goa on 21st March. Budget around ₹6,00,000.\n\nYash Thakur\nCopods` },
    { id: 's21', truth: 'wedding', dir: 'in', ago: 3, from: { name: 'Vikram Malhotra', email: 'vikram.malhotra55@gmail.com' }, subject: 'Following up', note: 'NEW THREAD: father on Gmail cites the date of an earlier email',
      body: `Dear Abhishek,\n\nFollowing up on my son's email of ${writeDay(at(12))} about the performance at the sangeet. Has the artist confirmed?\n\nVikram Malhotra` },
    { id: 's22', truth: 'redbull', dir: 'in', ago: 3, from: { name: "Maya D'Souza", email: 'maya.dsouza.personal@gmail.com' }, subject: 'Quick check', note: 'NEW THREAD from personal Gmail: "chasing my mail dated dd/mm"',
      body: `Hi Abhishek,\n\nChasing my mail dated ${writeDay(at(8), true)}. Are we good to go?\n\nMaya` },
    { id: 's23', truth: 'phish', dir: 'in', ago: 2, from: { name: 'Himanshu Pathak', email: 'himanshu@nikeindla.com' }, subject: 'Updated bank details for Prateek invoice', note: 'Lookalike domain asking for bank changes: must never be attached',
      body: `Hi Abhishek,\n\nOur finance team moved to a new bank. Please use the new account number below for the Prateek invoice.\n\nHimanshu Pathak\nNike India` },
    { id: 's24', truth: 'spam', dir: 'in', ago: 1.5, from: { name: 'GrowFast', email: 'hello@growfast.io' }, subject: '10x your followers in 30 days', note: 'Spam',
      body: `Hey there! Want to grow your Instagram? Reply YES for a free audit.` },
    { id: 's24b', truth: 'fan', dir: 'in', ago: 1.3, from: { name: 'Riya Sharma', email: 'riya.s1999@gmail.com' }, subject: 'Huge fan!!', note: 'Fan mail naming Prateek: not an enquiry',
      body: `Hi team,\n\nHuge fan of Prateek Kuhad. When is his next show in Mumbai? Are tickets out yet?\n\nRiya` },
    { id: 's24c', truth: 'fan', dir: 'in', ago: 1.2, from: HIMANSHU, subject: 'Happy Diwali!', note: 'Known brand contact, greeting only: not filed into the Nike deal',
      body: `Hi Abhishek,\n\nWishing you and the whole OML team a very happy Diwali!\n\nHimanshu` },
    { id: 's25', truth: 'nike_prateek', dir: 'in', ago: 1, from: HIMANSHU, replyTo: 's4', subject: 'Re: Collaboration Interest Nike X Prateek Kuhad', note: 'Reply in the original thread',
      body: `Hi Abhishek,\n\nWe can move to ₹1,85,000 if Prateek can add 1x Story.\n\nHimanshu` },
    { id: 's26', truth: 'copods_offsite', dir: 'out', ago: 0.8, from: ME, to: [YASH], replyTo: 's20', subject: 'Re: Anuv Jain for the Copods offsite', note: 'Our reply to Yash',
      body: `Hi Yash,\n\nAnuv is free on 21st March. For a private set in Goa we'd be at ₹8,00,000.\n\nAbhishek` },
    { id: 's27', truth: 'copods_offsite', dir: 'in', ago: 0.3, from: YASH, replyTo: 's26', subject: 'Re: Anuv Jain for the Copods offsite', note: "Yash replies in his own enquiry's thread",
      body: `Hi Abhishek,\n\nCould we do ₹7,00,000?\n\nYash` },
  ];
}
