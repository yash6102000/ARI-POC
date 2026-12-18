import type { Addr, InboundInput, LinkClass, State } from '../types';
import { ME } from '../data/seed';
import { emailsOfThread } from './select';
import { normSubject, writeDay } from './text';

export interface Scenario {
  id: string;
  category?: string;
  name: string;
  blurb: string;
  build: (s: State) => InboundInput;
  /** Acceptable outcomes. enquiryId undefined = must NOT be attached to any existing enquiry automatically. */
  expect: { cls: LinkClass[]; enquiryId?: string };
  /** Expected artist id and company (brand short name) the system should resolve; null = should not claim one. */
  entities?: { artist: string | null; brand: string | null };
}

const HIMANSHU: Addr = { name: 'Himanshu Pathak', email: 'himanshu@nikeindia.com' };
const KARAN: Addr = { name: 'Karan Malhotra', email: 'karan.malhotra@adidas.co.in' };
const lastOf = (s: State, threadId: string) => emailsOfThread(s, threadId).at(-1)!;

export const SCENARIOS: Scenario[] = [
  {
    id: 'same-thread',
    name: 'Reply in the same thread',
    blurb: 'Himanshu replies to the latest email. The In-Reply-To header settles it.',
    expect: { cls: ['header_match'], enquiryId: 'e1' },
    build: (s) => {
      const last = lastOf(s, 't1');
      return {
        from: HIMANSHU,
        to: [ME],
        subject: `Re: ${normSubject(last.subject)}`,
        inReplyTo: last.messageId,
        body: `Hi Abhishek,\n\nThanks, looking forward to your number. If it helps, we can move to ₹1,85,000 if Prateek can add 1x Story.\n\nBest,\nHimanshu`,
      };
    },
  },
  {
    id: 'header-subject-changed',
    name: 'Reply with an edited subject',
    blurb: 'Same thread headers, but the subject line was rewritten. Headers still win.',
    expect: { cls: ['header_match'], enquiryId: 'e1' },
    build: (s) => ({
      from: HIMANSHU,
      to: [ME],
      subject: 'Budget approval',
      inReplyTo: lastOf(s, 't1').messageId,
      body: `Hi Abhishek,\n\nFinance has approved a little more headroom. Waiting on your final number.\n\nHimanshu`,
    }),
  },
  {
    id: 'new-thread-same-sender',
    name: 'New thread, same sender',
    blurb: 'Himanshu starts a fresh email instead of replying. There are no headers, so it is matched on content.',
    expect: { cls: ['auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: HIMANSHU,
      to: [ME],
      subject: 'Nike x Prateek — updated shoot dates',
      body: `Hi Abhishek,\n\nStarting a fresh email as our older one got buried. Quick update on the Run Your City campaign with Prateek Kuhad: the shoot window for the 2 Reels has moved to 8th–10th July.\n\nStill keen to close on the commercials this week.\n\nBest,\nHimanshu Pathak\nBrand Partnerships, Nike India\n+91 97661 35517`,
    }),
  },
  {
    id: 'forwarded',
    name: 'Forwarded by your teammate',
    blurb: 'A colleague at OML forwards a Nike email. The linker scores the original sender.',
    expect: { cls: ['auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Megha Rao', email: 'megha@oml.in' },
      to: [ME],
      subject: 'Fwd: Nike x Prateek — usage rights',
      body: `Abhishek, this landed in my inbox. I think it's yours.\n\n---------- Forwarded message ---------\nFrom: Himanshu Pathak <himanshu@nikeindia.com>\nDate: Thu, Dec 10, 2026\nSubject: Nike x Prateek — usage rights\nTo: Megha Rao <megha@oml.in>\n\nHi Megha,\n\nCould you help with Prateek Kuhad's usage-rights terms for the Nike Reels? We'd like 6 months of paid usage.\n\nThanks,\nHimanshu`,
    }),
  },
  {
    id: 'quoted-history',
    name: 'New subject and sender, quoted history',
    blurb: "Nike's vendor desk writes from a new address with a new subject, but quotes the old thread.",
    expect: { cls: ['auto_link', 'review'], enquiryId: 'e1' },
    build: (s) => {
      const m = lastOf(s, 't1');
      const quote = m.body.split('\n').map((l) => `> ${l}`).join('\n');
      const d = new Date(m.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      return {
        from: { name: 'Nike Vendor Desk', email: 'vendors@nikeindia.com' },
        to: [ME],
        subject: 'Vendor onboarding — OML',
        body: `Hi Abhishek,\n\nHimanshu asked us to start vendor onboarding. Please share your PAN, GST certificate and bank details.\n\nRegards,\nVendor Management, Nike India\n\nOn ${d}, Abhishek Oswal <abhishek@oml.in> wrote:\n${quote}`,
      };
    },
  },
  {
    id: 'colleague-same-domain',
    name: 'Colleague from the same company',
    blurb: 'Someone new at nikeindia.com picks up the conversation. It should probably link, but a human should confirm.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Riya Mehta', email: 'riya.mehta@nikeindia.com' },
      to: [ME],
      subject: 'Prateek Kuhad x Nike — contract next steps',
      body: `Hi Abhishek,\n\nI'm Riya from Nike India's legal team, joining the campaign Himanshu has been discussing with you. Before we finalise at ₹1,77,000, could you share Prateek's usage-rights expectations for the Reels?\n\nThanks,\nRiya Mehta\nLegal, Nike India`,
    }),
  },
  {
    id: 'personal-gmail',
    name: 'Same person, personal Gmail',
    blurb: 'Himanshu writes from Gmail. The domain is ignored, but his name, phone and the artist still match.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Himanshu Pathak', email: 'himanshu.pathak@gmail.com' },
      to: [ME],
      subject: 'Following up — Prateek campaign',
      body: `Hi Abhishek,\n\nWriting from my personal email as I'm travelling and locked out of work mail. Any update on the final number for Prateek's Nike campaign? Our team wants to lock it this week.\n\nHimanshu\n+91 97661 35517`,
    }),
  },
  {
    id: 'new-brief-same-sender',
    name: 'Same sender, explicitly a new brief',
    blurb: 'Same person and artist, but a separate campaign. It must not merge into the running deal.',
    expect: { cls: ['review', 'new_enquiry'] },
    build: () => ({
      from: HIMANSHU,
      to: [ME],
      subject: 'Separate brief — Nike Football x Prateek',
      body: `Hi Abhishek,\n\nThis is a new campaign, separate from Run Your City. Nike Football wants Prateek Kuhad for a matchday anthem film in September. Happy to discuss on a call.\n\nBest,\nHimanshu Pathak\nNike India`,
    }),
  },
  {
    id: 'same-domain-other-artist',
    name: 'Same company, different artist',
    blurb: 'Another Nike team asks about When Chai Met Toast. A shared domain alone must not cause a link.',
    expect: { cls: ['new_enquiry', 'review'] },
    build: () => ({
      from: { name: 'Neha Iyer', email: 'neha.iyer@nikeindia.com' },
      to: [ME],
      subject: 'Nike Football x When Chai Met Toast',
      body: `Hi Abhishek,\n\nNeha from Nike's football team. We're planning a matchday film and would love When Chai Met Toast to soundtrack it: 1x Reel and 1x Post. Budget around ₹2,50,000.\n\nCheers,\nNeha Iyer\nNike India`,
    }),
  },
  {
    id: 'same-artist-other-brand',
    name: 'Same artist, different brand',
    blurb: 'Lenskart asks about Prateek. A shared artist alone must not cause a link.',
    expect: { cls: ['new_enquiry'] },
    build: () => ({
      from: { name: 'Aditi Sharma', email: 'aditi@lenskart.com' },
      to: [ME],
      subject: 'Lenskart x Prateek Kuhad',
      body: `Hi Abhishek,\n\nWe'd love Prateek Kuhad to front our winter eyewear drop with 2x Reels. Is he open to brand work in January?\n\nBest,\nAditi Sharma\nLenskart`,
    }),
  },
  {
    id: 'multi-artist',
    name: 'Mentions two artists',
    blurb: 'A Nike email names both Prateek and Ritviz. Ambiguous, so a human decides.',
    expect: { cls: ['review'] },
    build: () => ({
      from: { name: 'Kabir Sethi', email: 'kabir@nikeindia.com' },
      to: [ME],
      subject: 'Artist options for Nike Run Club',
      body: `Hi Abhishek,\n\nWe're shortlisting music partners for Nike Run Club Mumbai. Would either Prateek Kuhad or Ritviz be available in February? Looking at 1x Reel each.\n\nKabir Sethi\nNike India`,
    }),
  },
  {
    id: 'spotify-new-thread',
    name: 'Other enquiry: new thread',
    blurb: 'Tanya from Spotify starts a new thread about Anuv Jain. It should go to the Spotify enquiry, not Nike.',
    expect: { cls: ['auto_link'], enquiryId: 'e3' },
    build: () => ({
      from: { name: 'Tanya Kapoor', email: 'tanya.kapoor@spotify.com' },
      to: [ME],
      subject: 'Anuv Jain — Spotify Singles dates',
      body: `Hi Abhishek,\n\nFollowing up on the Spotify Singles session with Anuv Jain. We can do 24th or 26th January in Bengaluru. Does either work?\n\nTanya Kapoor\nSpotify India`,
    }),
  },
  // ---------- Long thread: 10 emails in one thread (adidas × Anuv Jain, e9), then a new thread ----------
  {
    id: 'long-reply-11th',
    name: 'Long thread: 11th reply in the same thread',
    blurb: 'After 10 emails in one thread, Karan simply replies again. The headers settle it, however long the thread is.',
    expect: { cls: ['header_match'], enquiryId: 'e9' },
    build: (s) => ({
      from: KARAN,
      to: [ME],
      subject: `Re: ${normSubject(lastOf(s, 't9').subject)}`,
      inReplyTo: lastOf(s, 't9').messageId,
      body: `Hi Abhishek,\n\nStill waiting on finance. Should have news early next week.\n\nKaran`,
    }),
  },
  {
    id: 'long-new-thread-no-artist',
    name: 'Long thread → new thread, artist never named',
    blurb:
      'After 10 emails, Karan starts a fresh email about paperwork. It never says "Anuv". It is matched through the thread history: same sender, exclusive domain, the agreed ₹4,20,000, and terms only this conversation used (Superstar Sessions, whitelisting, Bandra).',
    expect: { cls: ['auto_link'], enquiryId: 'e9' },
    build: () => ({
      from: KARAN,
      to: [ME],
      subject: 'PO + call sheet',
      body: `Hi Abhishek,\n\nStarting a new mail for the paperwork so it doesn't get buried. Finance has cleared ₹4,20,000 for the Superstar Sessions package, including whitelisting and 6 months paid usage.\n\nPO draft and the Bandra call sheet for 18th January to follow. Could you confirm how you'd like the moodboard approval to work?\n\nThanks,\nKaran`,
    }),
  },
  {
    id: 'long-new-thread-colleague',
    name: 'Long thread → new thread from a colleague',
    blurb: "Someone from adidas finance who wasn't on the 10 emails writes in. The thread history still points to e9, but a new sender means a human confirms.",
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e9' },
    build: () => ({
      from: { name: 'Priya Nair', email: 'priya.nair@adidas.co.in' },
      to: [ME],
      subject: 'Invoice details for vendor setup',
      body: `Hello Abhishek,\n\nKaran mentioned the Superstar Sessions deal is approved. Please raise the invoice to adidas India Marketing Pvt Ltd and include the whitelisting line item separately.\n\nRegards,\nPriya Nair\nFinance, adidas India`,
    }),
  },
  {
    id: 'long-quotes-mid-thread',
    name: 'Long thread → new thread quoting email #5',
    blurb: 'Karan replies from his phone, which drops the headers. He quotes email #5 of 10, not the latest. The whole history is searched, not only the last message.',
    expect: { cls: ['auto_link'], enquiryId: 'e9' },
    build: (s) => {
      const m5 = s.emails.find((e) => e.id === 'm9-5')!;
      return {
        from: KARAN,
        to: [ME],
        subject: 'usage',
        body: `Quick one: can the 6 months start from the first ad flight rather than the shoot date?\n\nSent from my iPhone\n\nOn ${new Date(m5.date).toDateString()}, Karan Malhotra <karan.malhotra@adidas.co.in> wrote:\n${m5.body.split('\n').map((l) => `> ${l}`).join('\n')}`,
      };
    },
  },
  {
    id: 'long-same-sender-new-brief',
    name: 'Long thread → same sender, a different campaign',
    blurb: 'Karan starts a new thread for a separate Ritviz campaign. Same sender and domain, but a different artist and a new brief, so it must not merge into the Anuv deal.',
    expect: { cls: ['new_enquiry', 'review'] },
    build: () => ({
      from: KARAN,
      to: [ME],
      subject: 'Another idea — Ritviz for adidas Running',
      body: `Hi Abhishek,\n\nSeparate from Superstar Sessions: this is a new campaign. adidas Running wants Ritviz for 2x Reels in March. Budget around ₹5,00,000.\n\nKaran`,
    }),
  },
  // ---------- Identity / client edge cases ----------
  {
    id: 'cc-original-contact',
    name: 'New person, original contact on CC',
    blurb: "Riya starts a new thread and CCs Himanshu. Someone already on the deal being looped in is strong evidence.",
    expect: { cls: ['auto_link', 'review'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Riya Mehta', email: 'riya.mehta@nikeindia.com' },
      to: [ME],
      cc: [HIMANSHU],
      subject: 'Contract draft',
      body: `Hi Abhishek,\n\nLooping in Himanshu. Attached is our standard influencer agreement for Prateek's Reels. Please send redlines by Friday.\n\nRiya Mehta\nLegal, Nike India`,
    }),
  },
  {
    id: 'headers-stripped-same-subject',
    name: 'Headers stripped, same subject',
    blurb: "Himanshu's mail client dropped In-Reply-To, but kept \"Re: Collaboration Interest Nike X Prateek Kuhad\". An identical subject counts as strong evidence.",
    expect: { cls: ['auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: HIMANSHU,
      to: [ME],
      subject: 'Re: Collaboration Interest Nike X Prateek Kuhad',
      body: `Hi Abhishek,\n\nAny update on the final number? Would like to lock this by Thursday.\n\nHimanshu`,
    }),
  },
  {
    id: 'artist-typo',
    name: 'Artist name misspelt',
    blurb: 'A new Nike sender writes "Prateik Kuhaad". The typo still matches, and because Nike × Prateek is already open, it must not become a duplicate.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Dev Arora', email: 'dev.arora@nikeindia.com' },
      to: [ME],
      subject: 'Shoot logistics',
      body: `Hi Abhishek,\n\nDev from Nike's production team. For Prateik Kuhaad's shoot, can we get his travel preferences and any rider requirements?\n\nThanks,\nDev`,
    }),
  },
  {
    id: 'agency-on-behalf',
    name: 'PR agency writing on the brand’s behalf',
    blurb: 'An outside agency (madisonpr.in) writes about Nike × Prateek. Weak identity signals, but the same brand × artist is already open, so it goes to review, not a duplicate.',
    expect: { cls: ['review'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Ritu Sen', email: 'ritu@madisonpr.in' },
      to: [ME],
      subject: 'Press kit request',
      body: `Hello Abhishek,\n\nWe handle PR for Nike India. For the upcoming Prateek Kuhad collaboration, could you share an approved bio and press photos?\n\nBest,\nRitu Sen\nMadison PR`,
    }),
  },
  {
    id: 'rejected-revived',
    name: 'A rejected deal comes back',
    blurb: 'Zomato returns months later in a new thread. It is the same conversation, but reopening a rejected deal needs a human.',
    expect: { cls: ['review'], enquiryId: 'e6' },
    build: () => ({
      from: { name: 'Ishaan Gupta', email: 'ishaan@zomato.com' },
      to: [ME],
      subject: 'Revisiting Feeding India with Prateek',
      body: `Hi Abhishek,\n\nWe've moved the Feeding India fundraiser to March, which should clear Prateek Kuhad's tour. Would he reconsider at ₹6,00,000?\n\nIshaan Gupta\nZomato`,
    }),
  },
  {
    id: 'out-of-office',
    name: 'Out-of-office auto-reply (new thread)',
    blurb: 'An auto-reply arrives without thread headers. It belongs to Nike × Prateek, but it must never create an enquiry or auto-link: a person files it.',
    expect: { cls: ['review'], enquiryId: 'e1' },
    build: () => ({
      from: HIMANSHU,
      to: [ME],
      subject: 'Automatic reply: Nike x Prateek',
      body: `I'm currently out of office until Monday with limited access to email. For urgent matters please contact riya.mehta@nikeindia.com.`,
    }),
  },
  // ---------- Artist detection without the artist's name ----------
  {
    id: 'artist-inbox',
    name: "Sent to the artist's own inbox",
    blurb: 'Myntra writes to prateek@oml.in and never names him. The inbox it was sent to identifies the artist.',
    expect: { cls: ['new_enquiry'] },
    build: () => ({
      from: { name: 'Kavya Iyer', email: 'kavya@myntra.com' },
      to: [{ name: 'Prateek Kuhad (OML)', email: 'prateek@oml.in' }],
      subject: 'Winter edit collaboration',
      body: `Hi team,\n\nWe'd love to feature him in our winter edit: 2x Reels and 1x Post in January. What would the fee look like?\n\nKavya Iyer\nMyntra`,
    }),
  },
  {
    id: 'instagram-handle',
    name: 'Artist named only by Instagram handle',
    blurb: 'A new Nike sender refers to "@prateekkuhad". The handle identifies the artist, and Nike × Prateek is already open, so no duplicate is created.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Tara Singh', email: 'tara.singh@nikeindia.com' },
      to: [ME],
      subject: 'Collab post copy',
      body: `Hi Abhishek,\n\nTara from Nike social. Can we get approval on the collab post caption tagging @prateekkuhad before we schedule it?\n\nTara`,
    }),
  },
  {
    id: 'song-reference',
    name: 'Artist named only by a song',
    blurb: 'Cadbury wants to license "Kasoor" and never names the artist. The song title identifies Prateek.',
    expect: { cls: ['new_enquiry'] },
    build: () => ({
      from: { name: 'Neel Desai', email: 'neel.desai@cadbury.co.in' },
      to: [ME],
      subject: 'Music licensing for Diwali film',
      body: `Hello,\n\nWe'd like to license Kasoor for our Diwali film, plus 1x Reel from the artist. Is this possible in October?\n\nNeel Desai\nCadbury`,
    }),
  },
  {
    id: 'multi-artist-new-deal',
    name: 'New deal naming two artists',
    blurb: 'Swiggy asks for Ritviz and Anuv Jain together. The system does not guess: a new enquiry is created and a person picks the artist.',
    expect: { cls: ['new_enquiry', 'review'] },
    build: () => ({
      from: { name: 'Arnav Bose', email: 'arnav@swiggy.in' },
      to: [ME],
      subject: 'Swiggy Instamart festival line-up',
      body: `Hi Abhishek,\n\nWe're building a line-up for our March festival and want Ritviz and Anuv Jain on the same bill. Could you share availability?\n\nArnav Bose\nSwiggy`,
    }),
  },

  // ---------- Not from the company domain ----------
  {
    id: 'personal-email-name-variant',
    name: 'Personal email, different display name',
    blurb: '"H. Pathak" writes from hp.music@gmail.com and never names the artist. The signature phone matches Himanshu, and the email talks about the Run Your City Reels.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'H. Pathak', email: 'hp.music@gmail.com' },
      to: [ME],
      subject: 'From my personal id',
      body: `Hi Abhishek,\n\nOn leave this week so writing from here. Did you get a chance to finalise the number for the Run Your City Reels? Finance wants it before the monsoon launch.\n\nHimanshu\n+91 97661 35517`,
    }),
  },
  {
    id: 'personal-email-new-person',
    name: 'Personal email, a person never seen before',
    blurb: 'A new Nike brand manager writes from Gmail. Nothing matches by identity, but Nike × Prateek is already open, so it goes to review, not a duplicate.',
    expect: { cls: ['review'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Sana Kapoor', email: 'sana.kapoor88@gmail.com' },
      to: [ME],
      subject: 'Introduction',
      body: `Hi Abhishek,\n\nI've just joined Nike India as brand manager and I'm taking over the Prateek Kuhad campaign from Himanshu. Using my personal email until IT sets me up.\n\nSana Kapoor\nNike India`,
    }),
  },
  {
    id: 'teammate-personal-gmail',
    name: 'Teammate forwards from personal Gmail',
    blurb: "Megha (OML) forwards Himanshu's email from her Gmail. She is recognised as a teammate, and the original sender is what gets scored.",
    expect: { cls: ['auto_link', 'review'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Megha Rao', email: 'megha.rao.92@gmail.com' },
      to: [ME],
      subject: 'Fwd: Prateek — revised shoot plan',
      body: `Sending from my phone, see below.\n\n---------- Forwarded message ---------\nFrom: Himanshu Pathak <himanshu@nikeindia.com>\nSubject: Prateek — revised shoot plan\n\nHi Megha,\n\nSharing the revised shoot plan for Prateek Kuhad's 2 Reels: we're now shooting at the Bandstand location on 9th July.\n\nHimanshu`,
    }),
  },
  {
    id: 'brand-alt-domain',
    name: "Brand's other domain (nike.com)",
    blurb: 'Someone from the global nike.com domain writes. nike.com and nikeindia.com both belong to Nike, so the company still matches.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: { name: 'Lucas Meyer', email: 'lucas.meyer@nike.com' },
      to: [ME],
      subject: 'Global usage request',
      body: `Hi Abhishek,\n\nLucas from Nike Global. We'd like to reuse Prateek Kuhad's Run Your City Reels in other APAC markets. Can we discuss the extension?\n\nLucas`,
    }),
  },
  {
    id: 'lookalike-domain',
    name: 'Lookalike domain asking for bank changes',
    blurb: '"Himanshu Pathak" writes from nikeindla.com (an l instead of an i) asking to send payment to a new account. It is flagged as possible impersonation and never auto-linked.',
    expect: { cls: ['review'] },
    build: () => ({
      from: { name: 'Himanshu Pathak', email: 'himanshu@nikeindla.com' },
      to: [ME],
      subject: 'Updated bank details for Prateek invoice',
      body: `Hi Abhishek,\n\nOur finance team has moved to a new bank. Please use the new account number below for the Prateek invoice and confirm once updated.\n\nHimanshu Pathak\nNike India`,
    }),
  },
  // ---------- Personal on BOTH sides: no company domain anywhere ----------
  {
    id: 'personal-both-same-person',
    name: 'Personal → personal: same person, another address',
    blurb: 'Rohit booked from Gmail. Now he writes from Yahoo and never names the artist. With no company domain on either side, his signature phone, the Leela / sangeet details and the ₹13,50,000 place it.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e10' },
    build: () => ({
      from: { name: 'Rohit M', email: 'rohitm.1987@yahoo.com' },
      to: [ME],
      subject: 'Sound check timing',
      body: `Hi Abhishek,\n\nWriting from my other email. For the sangeet at the Leela, can the sound check happen at 4pm? Also confirming we're fine at ₹13,50,000 all-in.\n\nRohit\n+91 98111 22334`,
    }),
  },
  {
    id: 'personal-both-family-cc',
    name: 'Personal → personal: family member, original on Cc',
    blurb: "The bride writes from her own Gmail and CCs her brother's Gmail. Rohit on Cc plus Ritviz and the Udaipur sangeet tie it to the booking.",
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e10' },
    build: () => ({
      from: { name: 'Ananya Malhotra', email: 'ananya.m.weds@gmail.com' },
      to: [ME],
      cc: [{ name: 'Rohit Malhotra', email: 'rohit.malhotra.events@gmail.com' }],
      subject: 'Song request for the sangeet',
      body: `Hi Abhishek,\n\nI'm Ananya, the bride! Rohit looped me in. Could Ritviz open with Udd Gaye at our sangeet in Udaipur? It's our song.\n\nAnanya`,
    }),
  },
  {
    id: 'personal-both-planner',
    name: 'Personal → personal: planner, no Cc',
    blurb: "A wedding planner on Gmail, never seen before and nobody CC'd. The same artist, the same date (14th February) and the same venue point to the booking, so a person confirms.",
    expect: { cls: ['review'], enquiryId: 'e10' },
    build: () => ({
      from: { name: 'Meher Sethi', email: 'meher.weddingplanner@gmail.com' },
      to: [ME],
      subject: 'Tech and hospitality',
      body: `Hi Abhishek,\n\nI'm the planner for the wedding at The Leela Palace, Udaipur. For Ritviz's set on 14th February, please share the tech rider and hospitality needs.\n\nMeher Sethi`,
    }),
  },
  {
    id: 'personal-both-planner-date-only',
    name: 'Personal → personal: only artist + date',
    blurb: 'A Gmail sender gives nothing but the artist and the date: "Ritviz, 14th February". For a private booking with no brand, the same artist on the same date is the same booking, so it goes to review, never a duplicate.',
    expect: { cls: ['review'], enquiryId: 'e10' },
    build: () => ({
      from: { name: 'Tanvi', email: 'tanvi.events.co@gmail.com' },
      to: [ME],
      subject: 'Lighting',
      body: `Hello,\n\nHandling lights for the Ritviz performance on 14th February. Who should I coordinate with on his team?\n\nTanvi`,
    }),
  },
  {
    id: 'personal-both-different-event',
    name: 'Personal → personal: different wedding, same artist',
    blurb: 'Another family on Gmail wants Ritviz for a Jaipur wedding on 2nd March. Personal addresses and the same artist are not enough: it must become its own enquiry.',
    expect: { cls: ['new_enquiry'] },
    build: () => ({
      from: { name: 'Kabir Anand', email: 'kabir.anand@gmail.com' },
      to: [ME],
      subject: 'Wedding performance enquiry',
      body: `Hi,\n\nWe'd love Ritviz to perform at my brother's wedding in Jaipur on 2nd March. Budget around ₹10,00,000. Is he available?\n\nKabir Anand`,
    }),
  },
  // ---------- Follow-ups that point back at an earlier email (any address) ----------
  {
    id: 'followup-email-date',
    name: 'Follow-up citing the date of an earlier email',
    blurb: "Rohit's father writes from his own Gmail: \"following up on my son's email of <date>\". He never names the artist. The date matches an email on the wedding booking.",
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e10' },
    build: (s) => ({
      from: { name: 'Vikram Malhotra', email: 'vikram.malhotra55@gmail.com' },
      to: [ME],
      subject: 'Following up',
      body: `Dear Abhishek,\n\nFollowing up on my son's email of ${writeDay(s.emails.find((e) => e.id === 'm10-1')!.date)} about the performance at the sangeet. Has the artist confirmed?\n\nRegards,\nVikram Malhotra`,
    }),
  },
  {
    id: 'followup-numeric-date',
    name: 'Follow-up with a dd/mm email date, personal address',
    blurb: 'Maya writes from her personal Gmail: "chasing my mail dated 03/12". No artist or brand named. Her name and that email date point to the Red Bull enquiry.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e7' },
    build: (s) => ({
      from: { name: "Maya D'Souza", email: 'maya.dsouza.personal@gmail.com' },
      to: [ME],
      subject: 'Quick check',
      body: `Hi Abhishek,\n\nChasing my mail dated ${writeDay(s.emails.find((e) => e.id === 'm7-1')!.date, true)}. Are we good to go?\n\nMaya`,
    }),
  },
  {
    id: 'followup-subject-reference',
    name: 'Follow-up quoting the earlier subject, unrelated company address',
    blurb: 'Rohit writes from his family business address (malhotratextiles.in, nothing to do with the booking) and quotes his earlier subject line. Name, artist and subject tie it to the booking.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e10' },
    build: () => ({
      from: { name: 'Rohit Malhotra', email: 'rohit@malhotratextiles.in' },
      to: [ME],
      subject: 'Confirmation',
      body: `Hi Abhishek,\n\nRe my earlier email "Ritviz for our wedding sangeet, Udaipur": can we lock the 60-minute set this week?\n\nRohit`,
    }),
  },
  {
    id: 'followup-ref-code',
    name: 'Reference number only (PO-77812)',
    blurb: 'A Gmail address says payment against PO-77812 was released, and nothing else. That PO number appears only in the Nike × Ritviz invoice thread.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e2' },
    build: () => ({
      from: { name: 'AP Helpdesk', email: 'ap.helpdesk.vendor@gmail.com' },
      to: [ME],
      subject: 'Payment released',
      body: `Hello,\n\nPayment against PO-77812 has been released today. Please confirm receipt.\n\nAP Helpdesk`,
    }),
  },
  {
    id: 'followup-nothing-matches',
    name: 'Says "following up", but nothing matches',
    blurb: 'A college fest organiser "follows up on my email last week" about Anuv Jain. No earlier email, person or topic matches any enquiry, so a new enquiry is created with a warning.',
    expect: { cls: ['new_enquiry'] },
    build: () => ({
      from: { name: 'Ishita Rao', email: 'ishita.fest@gmail.com' },
      to: [ME],
      subject: 'Following up: college fest',
      body: `Hi,\n\nFollowing up on my email last week about booking Anuv Jain for our college fest in March. Any update?\n\nIshita`,
    }),
  },
  {
    id: 'spam',
    name: 'Unrelated cold email',
    blurb: 'Growth-hacking spam. It is flagged as low-signal and never linked.',
    expect: { cls: ['new_enquiry'] },
    build: () => ({
      from: { name: 'GrowFast', email: 'hello@growfast.io' },
      to: [ME],
      subject: '10x your followers in 30 days',
      body: `Hey there!\n\nWant to grow your Instagram? Our proven system adds real followers fast. Reply YES for a free audit.\n\nGrowFast`,
    }),
  },
  {
    id: 'fan-next-show',
    name: 'Fan asks when the next show is',
    blurb: 'A fan on Gmail names Prateek and a song, and asks about his next show and tickets. Naming the artist is not a deal.',
    expect: { cls: ['not_enquiry'] },
    build: () => ({
      from: { name: 'Riya Sharma', email: 'riya.s1999@gmail.com' },
      to: [ME],
      subject: 'Huge fan!!',
      body: `Hi team,\n\nI am a huge fan of Prateek Kuhad. Cold/Mess got me through college. When is his next show in Mumbai? Are tickets out yet? Please come to Pune too!\n\nLove,\nRiya`,
    }),
  },
  {
    id: 'fan-greeting',
    name: 'Fan sends new-year wishes',
    blurb: 'A greeting to the artist and team, with no request at all.',
    expect: { cls: ['not_enquiry'] },
    build: () => ({
      from: { name: 'Neha Gupta', email: 'neha.gupta@outlook.com' },
      to: [ME],
      subject: 'Happy new year',
      body: `Wishing Anuv Jain and the whole team a very happy new year! Thank you for the music.\n\nNeha`,
    }),
  },
  {
    id: 'contact-festival-greeting',
    name: 'Brand contact sends Diwali wishes',
    blurb: 'Himanshu from Nike starts a new thread only to wish the team. A known contact, but no business: not filed into the Nike deal.',
    expect: { cls: ['not_enquiry'] },
    build: () => ({
      from: HIMANSHU,
      to: [ME],
      subject: 'Happy Diwali!',
      body: `Hi Abhishek,\n\nWishing you and the whole OML team a very happy Diwali!\n\nHimanshu`,
    }),
  },
  {
    id: 'fan-asks-to-book',
    name: 'Fan asks to book the artist',
    blurb: '"Huge fan" plus a booking request and a fee question. Business wording wins, so this is a real enquiry.',
    expect: { cls: ['new_enquiry', 'review'] },
    build: () => ({
      from: { name: 'Kabir Mehta', email: 'kabir.culturalsec@gmail.com' },
      to: [ME],
      subject: 'Ritviz for our college fest',
      body: `Hi,\n\nHuge fan of Ritviz! Can he perform at our college fest in Bengaluru on 21st March? What are his fees?\n\nKabir\nCultural Secretary`,
    }),
  },
  {
    id: 'contact-greeting-with-business',
    name: 'Diwali wishes plus a question about the quote',
    blurb: 'Himanshu wishes the team and asks about the quote for the Reels. The business line keeps it with the Nike deal.',
    expect: { cls: ['review', 'auto_link'], enquiryId: 'e1' },
    build: () => ({
      from: HIMANSHU,
      to: [ME],
      subject: 'Happy Diwali!',
      body: `Hi Abhishek,\n\nWishing you a very happy Diwali! Also, any update on the quote for Prateek's Reels? Finance wants to close this week.\n\nHimanshu`,
    }),
  },
];

const CATEGORY: Record<string, string> = {
  'same-thread': 'Headers',
  'header-subject-changed': 'Headers',
  'headers-stripped-same-subject': 'Headers',
  'new-thread-same-sender': 'Identity',
  forwarded: 'Identity',
  'colleague-same-domain': 'Identity',
  'personal-gmail': 'Personal / other domain',
  'cc-original-contact': 'Identity',
  'agency-on-behalf': 'Identity',
  'quoted-history': 'Content',
  'artist-typo': 'Content',
  'long-reply-11th': 'Long thread',
  'long-new-thread-no-artist': 'Long thread',
  'long-new-thread-colleague': 'Long thread',
  'long-quotes-mid-thread': 'Long thread',
  'long-same-sender-new-brief': 'Must stay separate',
  'new-brief-same-sender': 'Must stay separate',
  'same-domain-other-artist': 'Must stay separate',
  'same-artist-other-brand': 'Must stay separate',
  'multi-artist': 'Ambiguous',
  'spotify-new-thread': 'Identity',
  'rejected-revived': 'Lifecycle',
  'artist-inbox': 'Artist detection',
  'instagram-handle': 'Artist detection',
  'song-reference': 'Artist detection',
  'multi-artist-new-deal': 'Artist detection',
  'personal-email-name-variant': 'Personal / other domain',
  'personal-email-new-person': 'Personal / other domain',
  'teammate-personal-gmail': 'Personal / other domain',
  'brand-alt-domain': 'Personal / other domain',
  'lookalike-domain': 'Security',
  'personal-both-same-person': 'Personal on both sides',
  'personal-both-family-cc': 'Personal on both sides',
  'personal-both-planner': 'Personal on both sides',
  'personal-both-planner-date-only': 'Personal on both sides',
  'personal-both-different-event': 'Personal on both sides',
  'followup-email-date': 'Follow-up references',
  'followup-numeric-date': 'Follow-up references',
  'followup-subject-reference': 'Follow-up references',
  'followup-ref-code': 'Follow-up references',
  'followup-nothing-matches': 'Follow-up references',
  'out-of-office': 'Noise',
  spam: 'Noise',
  'fan-next-show': 'Not an enquiry',
  'fan-greeting': 'Not an enquiry',
  'contact-festival-greeting': 'Not an enquiry',
  'fan-asks-to-book': 'Not an enquiry',
  'contact-greeting-with-business': 'Not an enquiry',
};
for (const sc of SCENARIOS) sc.category = CATEGORY[sc.id] ?? 'Other';

/** What the system should conclude about artist and company for each scenario. */
const ENTITIES: Record<string, [string | null, string | null]> = {
  'same-thread': ['prateek', 'Nike'],
  'header-subject-changed': ['prateek', 'Nike'],
  'headers-stripped-same-subject': ['prateek', 'Nike'],
  'new-thread-same-sender': ['prateek', 'Nike'],
  forwarded: ['prateek', 'Nike'],
  'quoted-history': ['prateek', 'Nike'],
  'colleague-same-domain': ['prateek', 'Nike'],
  'personal-gmail': ['prateek', 'Nike'],
  'new-brief-same-sender': ['prateek', 'Nike'],
  'same-domain-other-artist': ['wcmt', 'Nike'],
  'same-artist-other-brand': ['prateek', 'Lenskart'],
  'multi-artist': [null, 'Nike'],
  'spotify-new-thread': ['anuv', 'Spotify'],
  'long-reply-11th': ['anuv', 'adidas'],
  'long-new-thread-no-artist': ['anuv', 'adidas'],
  'long-new-thread-colleague': ['anuv', 'adidas'],
  'long-quotes-mid-thread': ['anuv', 'adidas'],
  'long-same-sender-new-brief': ['ritviz', 'adidas'],
  'cc-original-contact': ['prateek', 'Nike'],
  'artist-typo': ['prateek', 'Nike'],
  'agency-on-behalf': ['prateek', 'Nike'],
  'rejected-revived': ['prateek', 'Zomato'],
  'out-of-office': ['prateek', 'Nike'],
  'artist-inbox': ['prateek', 'Myntra'],
  'instagram-handle': ['prateek', 'Nike'],
  'song-reference': ['prateek', 'Cadbury'],
  'multi-artist-new-deal': [null, 'Swiggy'],
  'personal-email-name-variant': ['prateek', 'Nike'],
  'personal-email-new-person': ['prateek', 'Nike'],
  'teammate-personal-gmail': ['prateek', 'Nike'],
  'brand-alt-domain': ['prateek', 'Nike'],
  'lookalike-domain': ['prateek', 'Nike'],
  spam: [null, 'Growfast'],
  'personal-both-same-person': ['ritviz', 'Malhotra family'],
  'personal-both-family-cc': ['ritviz', 'Malhotra family'],
  'personal-both-planner': ['ritviz', 'Malhotra family'],
  'personal-both-planner-date-only': ['ritviz', 'Malhotra family'],
  'personal-both-different-event': ['ritviz', null],
  'followup-email-date': ['ritviz', 'Malhotra family'],
  'followup-numeric-date': ['ritviz', 'Red Bull'],
  'followup-subject-reference': ['ritviz', 'Malhotra family'],
  'followup-ref-code': ['ritviz', 'Nike'],
  'followup-nothing-matches': ['anuv', null],
};
for (const sc of SCENARIOS) {
  const e = ENTITIES[sc.id];
  if (e) sc.entities = { artist: e[0], brand: e[1] };
}
