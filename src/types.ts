export interface Addr {
  name: string;
  email: string;
}

export type Direction = 'inbound' | 'outbound';

/** One RFC-822-ish message as stored by the (mock) mail server. */
export interface Email {
  id: string;
  messageId: string;
  inReplyTo?: string;
  references: string[];
  /** Conversation id assigned by the mail server (header-based threading). */
  mailThreadId: string;
  from: Addr;
  to: Addr[];
  cc: Addr[];
  subject: string;
  body: string;
  date: string;
  direction: Direction;
  sentViaPlatform?: boolean;
}

/** A mail-server conversation. The platform decides which enquiry it belongs to. */
export interface MailThread {
  id: string;
  subject: string;
  enquiryId: string | null;
  createdAt: string;
  /** The link decision that attached (or proposed attaching) this thread. */
  linkId?: string;
}

export interface RateItem {
  item: string;
  price: number;
}

export interface Artist {
  id: string;
  name: string;
  aliases: string[];
  /** Agency inboxes dedicated to this artist, e.g. prateek@oml.in. Mail sent there is about this artist. */
  inboxes: string[];
  /** Social handles, e.g. @prateekkuhad. */
  handles: string[];
  /** Distinctive song titles brands reference instead of the name. */
  songs: string[];
  agency: string;
  rateCard: RateItem[];
  floor: number;
  hue: number;
}

export interface Brand {
  id: string;
  name: string;
  short: string;
  domains: string[];
  aliases: string[];
  color: string;
}

export type EnquiryStatus = 'new' | 'negotiation' | 'accepted' | 'rejected' | 'archived';

export interface Offer {
  id: string;
  by: 'brand' | 'artist';
  amount: number;
  date: string;
  emailId?: string;
}

export interface PackageItem {
  item: string;
  qty: number;
}

export type DraftMode = 'counter' | 'accept' | 'decline' | 'reply';

export interface Draft {
  /** Last email the draft was written against; a newer email makes it stale. */
  basisEmailId: string;
  replyToEmailId: string;
  mode: DraftMode;
  to: Addr;
  subject: string;
  body: string;
  counter?: number;
  createdAt: string;
  /** The body exactly as generated, used to tell AI-made text from human edits. */
  generated?: string;
  /** Who wrote it: Gemini, or the rules template (fallback). */
  source?: 'llm' | 'template';
  model?: string;
  /** gemini | grok */
  provider?: string;
  /** Why the template was used instead of the model. */
  error?: string;
}

export interface AiSummary {
  summary: string;
  reason: string;
  citations: { claim: string; email: string }[];
  model: string;
  provider?: string;
  basisEmailId: string;
  createdAt: string;
  /** Figures in the summary that the emails don't support (then the rules summary is shown instead). */
  ungrounded: string[];
}

export interface AiOpinion {
  verdict: 'same_conversation' | 'new_enquiry' | 'unsure';
  enquiryId: string | null;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
  redFlags: string[];
  model: string;
  provider?: string;
  at: string;
  error?: string;
}

export interface Enquiry {
  id: string;
  title: string;
  artistId: string | null;
  brandId: string | null;
  brandName: string;
  agency: string;
  contact: Addr & { phone?: string };
  timeline: string;
  status: EnquiryStatus;
  tags: string[];
  package: PackageItem[];
  offers: Offer[];
  createdAt: string;
  updatedAt: string;
  draft?: Draft;
  remindAt?: string;
  notes: string;
  /** Set when the linker created this enquiry; it is removed if a human re-links the thread. */
  originLinkId?: string;
  /** Artists the email mentioned when the system could not pick one; the UI asks a person to choose. */
  artistOptions?: string[];
  /** Gemini's summary of the whole conversation, for the latest email. */
  aiSummary?: AiSummary;
}

export interface FeatureScore {
  key: string;
  label: string;
  weight: number;
  value: number;
  contribution: number;
  detail: string;
}

export interface Candidate {
  enquiryId: string;
  score: number;
  features: FeatureScore[];
  penalties: FeatureScore[];
  strongSignals: number;
}

/** not_enquiry: fan mail, greetings, "when is the next show". Never creates or joins an enquiry. */
export type LinkClass = 'header_match' | 'auto_link' | 'review' | 'new_enquiry' | 'not_enquiry';

export interface GuardrailHit {
  id: string;
  label: string;
  severity: 'info' | 'warn' | 'block';
  detail: string;
}

export interface TraceNode {
  node: string;
  status: 'ok' | 'skip' | 'warn' | 'block';
  detail: string;
}

export type LinkStatus = 'auto' | 'pending' | 'confirmed' | 'overridden' | 'ignored';

export interface ExtractedSummary {
  sender: Addr;
  forwardedBy?: Addr;
  domain: string;
  artists: string[];
  brands: string[];
  amounts: number[];
  deliverables: string[];
  phones: string[];
  hasQuote: boolean;
  newIntent: boolean;
  autoReply?: boolean;
  /** Fan mail or a greeting, with no business wording or amounts. */
  nonBusiness?: 'fan' | 'greeting' | null;
  /** Artist names matched despite a typo, e.g. `"prateik kuhad" ≈ Prateek Kuhad`. */
  fuzzyArtists?: string[];
  /** How each artist was recognised. */
  artistEvidence?: Evidence[];
  /** How each brand was recognised. */
  brandEvidence?: Evidence[];
  /** Registered brand domain this sender's domain imitates (possible phishing). */
  lookalike?: string;
  /** The email asks to change bank / payment details. */
  paymentChange?: boolean;
  /** A teammate writing from a personal address. */
  teammate?: Addr;
  /** Says it continues something earlier ("following up", "as discussed"). */
  followUp?: boolean;
  /** Reference numbers quoted in the email (PO-77812). */
  refCodes?: string[];
  /** Dates of earlier emails it refers to ("my mail dated 03/12"). */
  mailDateRefs?: string[];
}

export type EvidenceVia = 'name' | 'typo' | 'inbox' | 'handle' | 'song' | 'domain' | 'mention' | 'signature' | 'conversation';
export interface Evidence {
  id: string;
  via: EvidenceVia;
  text: string;
}

/** The linker's answer to "who is this from, which company, which artist" — with how it knows. */
export interface Resolution {
  identity: string;
  artistId: string | null;
  artistVia: string;
  brand: string | null;
  brandVia: string;
}

export interface LinkDecision {
  id: string;
  emailId: string;
  mailThreadId: string;
  cls: LinkClass;
  enquiryId: string | null;
  confidence: number;
  margin: number;
  candidates: Candidate[];
  guardrails: GuardrailHit[];
  trace: TraceNode[];
  extracted: ExtractedSummary;
  resolved?: Resolution;
  /** Gemini's second opinion (advisory). */
  ai?: AiOpinion;
  status: LinkStatus;
  createdAt: string;
  resolution?: { type: 'link' | 'new' | 'ignore'; enquiryId: string | null; at: string };
}

export interface Settings {
  internalDomains: string[];
  /** Your own people, so a teammate on a personal address is still recognised as internal. */
  team: Addr[];
  freemailDomains: string[];
  autoLinkThreshold: number;
  reviewThreshold: number;
  minMargin: number;
  me: Addr;
}

export interface State {
  version: 1;
  artists: Artist[];
  brands: Brand[];
  enquiries: Enquiry[];
  threads: MailThread[];
  emails: Email[];
  links: LinkDecision[];
  settings: Settings;
}

export interface InboundInput {
  from: Addr;
  to: Addr[];
  cc?: Addr[];
  subject: string;
  body: string;
  inReplyTo?: string;
  date?: string;
}
