import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy, Forward, Link2, Mail, MoreVertical,
  Paperclip, Phone, Printer, Reply, Send, Sparkles, Trash2, Type, X, Eye, GitMerge, ChevronsUpDown,
} from 'lucide-react';
import type { Email, Enquiry, LinkDecision, MailThread, State } from '../types';
import { useAppState, update } from '../store';
import { artistOf, brandOf, emailsOfEnquiry, emailsOfThread, isInternalEmail, packageLabel, sortedEnquiries, threadsOf } from '../engine/select';
import { assess, checkCitation, contextPacket, draftBasis, draftGuardrails, emailLabels, negotiationRows, summarySources, threadDigest } from '../engine/assist';
import { normSubject, splitQuoted } from '../engine/text';
import { aiDraft, discardDraft, editDraft, regenerateDraft, remindLater, resolve, sendDraft, setArtist, setNotes, setStatus, useBusy } from '../actions';
import { inr, longDate, pct, shortDate } from '../lib/format';
import { toast } from '../lib/toast';
import { Avatar, Badge, Modal, artistColor } from '../components/ui';
import { CLS_LABEL, LinkInspector } from '../components/LinkInspector';

const STATUS_TONE: Record<string, 'yellow' | 'green' | 'red' | 'blue' | 'neutral'> = {
  new: 'blue', negotiation: 'yellow', accepted: 'green', rejected: 'red', archived: 'neutral',
};
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export default function EnquiryDetail() {
  const { id } = useParams();
  const s = useAppState();
  const nav = useNavigate();
  const list = useMemo(() => sortedEnquiries(s).filter((e) => e.status !== 'archived'), [s]);
  const enq = s.enquiries.find((e) => e.id === id);
  const [tab, setTab] = useState<'summary' | 'attachments' | 'notes'>('summary');
  const [inspect, setInspect] = useState<string | null>(null);
  const [showCtx, setShowCtx] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  // Draft generation: drafts are written only when there is something to answer, and never sent automatically.
  const basis = enq ? draftBasis(s, enq) : null;
  const needDraft = !!enq && !!basis && (!enq.draft || enq.draft.basisEmailId !== basis);
  const drafting = useBusy(`draft:${id}`);
  useEffect(() => {
    if (!enq || !needDraft) return;
    // Gemini writes the summary + draft (the rules template is the fallback). Short debounce while paging.
    const t = setTimeout(() => void aiDraft(enq.id), 300);
    return () => clearTimeout(t);
  }, [enq?.id, needDraft, basis]);

  if (!enq) {
    return (
      <div className="empty">
        Enquiry not found. <Link to="/leads/enquiries">Back to enquiries</Link>
      </div>
    );
  }

  const idx = list.findIndex((e) => e.id === enq.id);
  const go = (d: number) => {
    const n = list[(idx + d + list.length) % list.length];
    if (n) nav(`/leads/enquiries/${n.id}`);
  };
  const artist = artistOf(s, enq);
  const brand = brandOf(s, enq);
  const brandColor = brand?.color ?? '#9aa5b1';
  const threads = threadsOf(s, enq.id);
  const a = assess(s, enq);
  const labels = emailLabels(s, enq);
  const lastEmailId = emailsOfEnquiry(s, enq.id).at(-1)?.id;
  const ai = enq.aiSummary;
  const useAi = !!ai && ai.basisEmailId === lastEmailId && ai.ungrounded.length === 0;
  const reviewQueued = s.links.filter((l) => l.status === 'pending' && l.cls === 'review' && l.candidates.some((c) => c.enquiryId === enq.id));
  const inspectLink = s.links.find((l) => l.id === inspect);

  return (
    <div className="detail">
      {/* ---------- Middle column ---------- */}
      <aside className="mid">
        <div className="mid-head">
          <button className="icon-btn" onClick={() => nav('/leads/enquiries')} aria-label="Back">
            <ArrowLeft size={17} />
          </button>
          <Avatar name={artist?.name ?? '?'} color={artist ? artistColor(artist.hue) : undefined} size={26} />
          {artist ? (
            <span className="mid-artist">{artist.name}</span>
          ) : (
            <label className="artist-picker" title="The system could not tell which artist this is for: pick one">
              <select defaultValue="" onChange={(e) => e.target.value && setArtist(enq.id, e.target.value)}>
                <option value="" disabled>
                  {enq.artistOptions?.length ? 'Which artist? (several named)' : 'Choose artist…'}
                </option>
                {[...s.artists]
                  .sort((x, y) => Number(enq.artistOptions?.includes(y.id) ?? 0) - Number(enq.artistOptions?.includes(x.id) ?? 0))
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {enq.artistOptions?.includes(a.id) ? ' (mentioned)' : ''}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <span className="pager">
            <button className="icon-btn" onClick={() => go(-1)}>
              <ChevronLeft size={15} />
            </button>
            <b>{idx + 1}</b>&nbsp;/&nbsp;{list.length}
            <button className="icon-btn" onClick={() => go(1)}>
              <ChevronRight size={15} />
            </button>
          </span>
        </div>

        <div className="contact">
          <Avatar name={enq.brandName} color={brandColor} size={48} />
          <div>
            <div className="contact-name">
              {enq.brandName} <span className="slash">/</span> {enq.agency} <span className="slash">/</span> {enq.contact.name.split(' ')[0]}
            </div>
            <div className="contact-line">
              <Mail size={13} /> {enq.contact.email}
              <button className="icon-btn tiny" onClick={() => navigator.clipboard?.writeText(enq.contact.email).then(() => toast('Email copied'))}>
                <Copy size={12} />
              </button>
            </div>
            {enq.contact.phone && (
              <div className="contact-line">
                <Phone size={13} /> {enq.contact.phone}
                <button className="icon-btn tiny" onClick={() => navigator.clipboard?.writeText(enq.contact.phone!).then(() => toast('Phone copied'))}>
                  <Copy size={12} />
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="meta">
          <div className="meta-row">
            <span>Project Timeline</span>
            <b>{enq.timeline}</b>
          </div>
          <div className="meta-row">
            <span>Status</span>
            <label className={`status-select ${STATUS_TONE[enq.status]}`}>
              {cap(enq.status)} <ChevronsUpDown size={12} />
              <select value={enq.status} onChange={(e) => setStatus(enq.id, e.target.value as Enquiry['status'])}>
                {['new', 'negotiation', 'accepted', 'rejected', 'archived'].map((x) => (
                  <option key={x} value={x}>
                    {cap(x)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="meta-row">
            <span>Email threads</span>
            <b>{threads.length}</b>
          </div>
        </div>

        <div className="tabs">
          {(['summary', 'attachments', 'notes'] as const).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {cap(t)}
            </button>
          ))}
        </div>

        {tab === 'summary' && <SummaryTab s={s} enq={enq} />}
        {tab === 'attachments' && <div className="empty small">No attachments on this enquiry yet.</div>}
        {tab === 'notes' && (
          <div className="notes">
            <textarea value={enq.notes} placeholder="Private notes for your team…" onChange={(e) => setNotes(enq.id, e.target.value)} />
          </div>
        )}
      </aside>

      {/* ---------- Main column ---------- */}
      <section className="main">
        <div className="main-scroll">
          <div className="title-row">
            <h1>{enq.title}</h1>
            <div className="title-actions">
              <button className="icon-btn" title="AI context: exactly what the model sees" onClick={() => setShowCtx(true)}>
                <Eye size={17} />
              </button>
              <button className="icon-btn" title="Forward">
                <Forward size={17} />
              </button>
              <button className="icon-btn" title="Print" onClick={() => window.print()}>
                <Printer size={17} />
              </button>
              <button className="icon-btn" title="More">
                <MoreVertical size={17} />
              </button>
            </div>
          </div>
          <div className="tags">
            {enq.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
            {enq.remindAt && (
              <span className="tag orange">
                <Clock size={11} /> Remind {shortDate(enq.remindAt)}
              </span>
            )}
          </div>

          {reviewQueued.map((l) => (
            <ReviewBanner key={l.id} s={s} link={l} enq={enq} onInspect={() => setInspect(l.id)} />
          ))}

          <ThreadList key={enq.id} s={s} enq={enq} threads={threads} onInspect={setInspect} brandColor={brandColor} />

          <div className="attention">
            <span className="attention-tab">
              <Sparkles size={13} fill="currentColor" /> {a.yourMove ? 'Need Attention' : 'Summary'}
            </span>
            <div className="attention-card">
              {useAi ? (
                <>
                  <p>
                    <b>Summary</b> - {ai!.summary}
                  </p>
                  <p>
                    <b>Reason</b> - {ai!.reason}
                  </p>
                  <div className="ai-by">
                    <span className="gchip info">Written by {ai!.provider === 'grok' ? 'Grok' : 'Gemini'} · {ai!.model}</span>
                    {ai!.citations.map((c, i) => {
                      // Every citation is verified: the cited email must contain the figures in the claim.
                      const chk = checkCitation(s, enq, c);
                      const ref = chk.actual ?? c.email;
                      const em = s.emails.find((e) => labels.get(e.id) === ref);
                      return (
                        <span
                          key={i}
                          className={`source ${chk.ok ? '' : chk.unsupported ? 'bad' : 'fixed'}`}
                          title={chk.ok ? 'Citation checked' : chk.unsupported ? 'No email contains this figure' : `Gemini cited ${c.email}; the figure is in ${chk.actual}`}
                        >
                          {c.claim} ← {ref}
                          {em ? ` · ${em.from.name.split(' ')[0]}, ${shortDate(em.date)}` : ''}
                          {!chk.ok && (chk.unsupported ? ' · not in any email' : ` · Gemini said ${c.email}`)}
                        </span>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <p>
                    <b>Summary</b> - {a.summary}
                  </p>
                  <p>
                    <b>Reason</b> - {a.reasons.join(' ')}
                  </p>
                  {ai && ai.basisEmailId === lastEmailId && ai.ungrounded.length > 0 && (
                    <p className="small warn-text">Gemini's summary was hidden because it cited figures the emails don't support ({ai.ungrounded.join(', ')}). Showing the rules summary.</p>
                  )}
                  {drafting && <p className="small muted">Gemini is reading the conversation…</p>}
                </>
              )}
              {summarySources(s, enq).length > 0 && (
                <div className="sources">
                  Grounded in:
                  {summarySources(s, enq).map((src) => (
                    <span key={src.claim} className="source" title={src.emailId}>
                      {src.claim} ← {src.who}, {src.when}
                      {threads.length > 1 ? ` · thread ${src.thread}` : ''}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <Composer s={s} enq={enq} generating={needDraft || drafting} composerRef={composerRef} />
        </div>

        <div className="action-bar">
          <button className="btn" onClick={() => composerRef.current?.focus()}>
            <Reply size={15} /> Reply
          </button>
          <button className="btn" onClick={() => setStatus(enq.id, 'accepted')} disabled={enq.status === 'accepted'}>
            <Check size={15} /> Accept Deal
          </button>
          <button className="btn" onClick={() => setStatus(enq.id, 'rejected')} disabled={enq.status === 'rejected'}>
            <X size={15} /> Reject Deal
          </button>
          <button className="btn" onClick={() => remindLater(enq.id)}>
            <Clock size={15} /> Remind Me Later
          </button>
        </div>
      </section>

      {inspectLink && (
        <Modal title="Why was this email linked?" onClose={() => setInspect(null)} wide>
          <LinkInspector s={s} link={inspectLink} />
        </Modal>
      )}
      {showCtx && (
        <Modal title="AI context packet: what the model sees for this enquiry" onClose={() => setShowCtx(false)} wide>
          <p className="muted small">
            Every thread attached to this enquiry is included in order, each with a note of how it got here. Emails still waiting in the review queue are
            left out until a human links them.
          </p>
          <pre className="ctx">{contextPacket(s, enq)}</pre>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- Summary tab (rate card + negotiation) ---------------- */

function SummaryTab({ s, enq }: { s: State; enq: Enquiry }) {
  const artist = artistOf(s, enq);
  const brand = brandOf(s, enq);
  const rows = negotiationRows(s, enq);
  const a = assess(s, enq);
  const [rateOpen, setRateOpen] = useState(false);
  return (
    <div className="summary-tab">
      <div className="rate-head">
        <button className="link-btn" onClick={() => setRateOpen(!rateOpen)}>
          Your Rate card <ChevronDown size={14} />
        </button>
        <Link to="#" className="link-btn">
          View all <ArrowUpRight size={14} />
        </Link>
      </div>
      {rateOpen && artist && (
        <div className="rate-card">
          {artist.rateCard.map((r) => (
            <div key={r.item}>
              <span>{r.item}</span>
              <b>{inr(r.price)}</b>
            </div>
          ))}
          <div className="rate-total">
            <span>{packageLabel(enq.package)}</span>
            <b>{inr(a.rate)}</b>
          </div>
          <div>
            <span>Floor</span>
            <b>{inr(artist.floor)}</b>
          </div>
        </div>
      )}
      <div className="section-label">Rate Negotiation</div>
      {a.yourMove && (
        <div className="your-move">
          <Sparkles size={13} fill="currentColor" /> Your Move
        </div>
      )}
      {!rows.length && <div className="empty small">No offers yet.</div>}
      <div className="offers">
        {rows.map((r, i) => {
          const isBrand = r.offer.by === 'brand';
          return (
            <div key={r.offer.id} className={`offer ${i === 0 && a.yourMove ? 'hl' : ''}`}>
              <div className="offer-rail">
                {isBrand ? (
                  <Avatar name={brand?.short ?? enq.brandName} color={brand?.color} size={28} />
                ) : (
                  <Avatar name={s.settings.me.name} color="#3b3b3b" size={28} />
                )}
                {i < rows.length - 1 && <span className="rail" />}
              </div>
              <div className="offer-body">
                <div className="offer-top">
                  <span>{isBrand ? (brand?.short ?? enq.brandName) : 'You'}</span>
                  <b>{inr(r.offer.amount)}</b>
                </div>
                <div className="muted small">{packageLabel(enq.package)}</div>
                <div className={`offer-note ${r.tone}`}>{r.note}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- Thread list: compact, expandable threads when there is more than one ---------------- */

function ThreadList({
  s, enq, threads, onInspect, brandColor,
}: { s: State; enq: Enquiry; threads: MailThread[]; onInspect: (id: string) => void; brandColor: string }) {
  const lastAt = (t: MailThread) => emailsOfThread(s, t.id).at(-1)?.date ?? t.createdAt;
  const latestId = threads.reduce<MailThread | undefined>((m, t) => (!m || lastAt(t) > lastAt(m) ? t : m), undefined)?.id;
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(latestId ? [latestId] : []));
  // When a newer thread arrives, open it too.
  useEffect(() => {
    if (latestId) setOpenIds((o) => (o.has(latestId) ? o : new Set([...o, latestId])));
  }, [latestId]);

  if (threads.length <= 1) {
    return (
      <div className="threads">
        {threads.map((t, i) => (
          <ThreadBlock key={t.id} s={s} enq={enq} thread={t} index={i} total={threads.length} onInspect={onInspect} brandColor={brandColor} />
        ))}
      </div>
    );
  }

  const allOpen = threads.every((t) => openIds.has(t.id));
  const emailCount = threads.reduce((n, t) => n + emailsOfThread(s, t.id).length, 0);
  const toggle = (id: string) =>
    setOpenIds((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <div className="threads compact">
      <div className="threads-bar">
        <span>
          <b>{threads.length} threads</b> · {emailCount} emails
        </span>
        <button className="link-btn small" onClick={() => setOpenIds(allOpen ? new Set() : new Set(threads.map((t) => t.id)))}>
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>
      {threads.map((t, i) => (
        <ThreadBlock
          key={t.id} s={s} enq={enq} thread={t} index={i} total={threads.length} onInspect={onInspect} brandColor={brandColor}
          collapsible collapsed={!openIds.has(t.id)} onToggle={() => toggle(t.id)}
        />
      ))}
    </div>
  );
}

function ThreadBlock({
  s, enq, thread, index, total, onInspect, brandColor, collapsible, collapsed, onToggle,
}: {
  s: State; enq: Enquiry; thread: MailThread; index: number; total: number; onInspect: (id: string) => void; brandColor: string;
  collapsible?: boolean; collapsed?: boolean; onToggle?: () => void;
}) {
  const emails = emailsOfThread(s, thread.id);
  const link = s.links.find((l) => l.id === thread.linkId);
  const [open, setOpen] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const long = emails.length > 5;
  const showDivider = total > 1 || !!link || long;
  const pending = link?.status === 'pending';
  const digest = threadDigest(s, enq, thread.id);
  // Long threads: first email, a fold, then the latest 3.
  const hidden = long && !expanded ? emails.slice(1, -3) : [];
  const visible = hidden.length ? [emails[0]!, ...emails.slice(-3)] : emails;

  const kind = index === 0 && !link ? 'Original thread' : 'New thread';
  const linkUi = link && link.cls !== 'header_match' && (
              <>
                <Badge tone={pending ? 'orange' : link.status === 'overridden' ? 'blue' : 'green'}>
                  {pending
                    ? `${link.cls === 'new_enquiry' ? 'AI created' : 'AI linked'} · ${pct(link.confidence)} · needs confirmation`
                    : link.status === 'confirmed'
                      ? 'Linked · confirmed by you'
                      : 'Linked · moved here by you'}
                </Badge>
                <button className="link-btn small" onClick={() => onInspect(link.id)}>
                  Why?
                </button>
                {pending && link.cls === 'auto_link' && (
                  <>
                    <button className="mini-btn ok" onClick={() => resolve(link.id, { type: 'link', enquiryId: enq.id })}>
                      <Check size={12} /> Confirm
                    </button>
                    <button className="mini-btn" onClick={() => resolve(link.id, { type: 'new' })}>
                      Not related
                    </button>
                  </>
                )}
                {pending && link.cls === 'new_enquiry' && (
                  <button className="mini-btn ok" onClick={() => resolve(link.id, { type: 'new' })}>
                    <Check size={12} /> Confirm new enquiry
                  </button>
                )}
              </>
  );
  const rows = visible.map((e, i) => (
    <div key={e.id}>
      <EmailRow s={s} e={e} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} brandColor={brandColor} />
      {i === 0 && hidden.length > 0 && (
        <button className="fold" onClick={() => setExpanded(true)}>
          <span className="fold-count">{hidden.length}</span> earlier emails in this thread
        </button>
      )}
    </div>
  ));

  if (collapsible) {
    const senders = [...new Map(emails.map((e) => [e.from.email, e.from])).values()];
    const last = emails.at(-1);
    return (
      <div className={`tcard ${collapsed ? '' : 'open'} ${pending ? 'pending' : ''}`}>
        <div
          className="tcard-head" role="button" tabIndex={0} aria-expanded={!collapsed} onClick={onToggle}
          onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onToggle?.(); } }}
        >
          <ChevronRight size={15} className="tcard-chev" />
          <div className="tcard-main">
            <div className="tcard-l1">
              <b>{kind}</b>
              <span className="tcard-subj">“{normSubject(thread.subject)}”</span>
            </div>
            <div className="tcard-l2">
              {digest.line}
              {collapsed && last && (
                <span className="tcard-last"> · last: {last.from.name.split(' ')[0]}, {shortDate(last.date)}</span>
              )}
            </div>
            {linkUi && (
              <div className="tcard-actions" onClick={(ev) => ev.stopPropagation()} onKeyDown={(ev) => ev.stopPropagation()}>
                {linkUi}
              </div>
            )}
          </div>
          <span className="tcard-people">
            {senders.slice(0, 3).map((p) => (
              <Avatar key={p.email} name={p.name} color={isInternalEmail(s, p.email) ? '#3b3b3b' : brandColor} size={22} />
            ))}
            {senders.length > 3 && <span className="tcard-more">+{senders.length - 3}</span>}
          </span>
        </div>
        {!collapsed && <div className="tcard-body">{rows}</div>}
      </div>
    );
  }

  return (
    <div className={`thread ${pending ? 'pending' : ''}`}>
      {showDivider && (
        <div className="divider">
          <span className="divider-line" />
          <span className="divider-label">
            <b>{kind}</b>
            <span className="muted">· “{normSubject(thread.subject)}” · {shortDate(thread.createdAt)}</span>
            {linkUi}
          </span>
          <span className="divider-line" />
        </div>
      )}
      {showDivider && <div className="digest">{digest.line}</div>}
      {rows}
    </div>
  );
}

function EmailRow({ s, e, open, onToggle, brandColor }: { s: State; e: Email; open: boolean; onToggle: () => void; brandColor: string }) {
  const internal = isInternalEmail(s, e.from.email);
  const { fresh, quoted } = splitQuoted(e.body);
  const [showQuoted, setShowQuoted] = useState(false);
  const snippet = fresh.replace(/\s+/g, ' ');
  return (
    <div className={`email ${open ? 'open' : ''}`}>
      <button className="email-row" onClick={onToggle}>
        <Avatar name={e.from.name} color={internal ? '#3b3b3b' : brandColor} size={28} badge={internal ? 'A' : undefined} />
        <span className="email-from">{e.from.name}</span>
        <span className="email-snippet">{snippet}</span>
        {e.sentViaPlatform && <Badge tone="green">Sent via platform</Badge>}
        <span className="email-date">{shortDate(e.date)}</span>
        <ChevronDown size={15} className={`chev ${open ? 'up' : ''}`} />
      </button>
      {open && (
        <div className="email-body">
          <div className="muted small">
            From {e.from.name} &lt;{e.from.email}&gt; · To {e.to.map((t) => t.email).join(', ')} · {longDate(e.date)}
          </div>
          <div className="muted small">Subject: {e.subject}</div>
          <pre>{fresh}</pre>
          {quoted && (
            <>
              <button className="link-btn small" onClick={() => setShowQuoted(!showQuoted)}>
                {showQuoted ? 'Hide' : 'Show'} quoted history
              </button>
              {showQuoted && <pre className="quoted">{quoted}</pre>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Review-queue banner ---------------- */

function ReviewBanner({ s, link, enq, onInspect }: { s: State; link: LinkDecision; enq: Enquiry; onInspect: () => void }) {
  const email = s.emails.find((e) => e.id === link.emailId);
  const c = link.candidates.find((x) => x.enquiryId === enq.id);
  if (!email || !c) return null;
  return (
    <div className="review-banner">
      <GitMerge size={16} />
      <div className="rb-text">
        <b>Possibly part of this conversation:</b> a new email from {email.from.name} &lt;{email.from.email}&gt;, “{email.subject}”
        <div className="muted small">
          {pct(c.score)} match · {CLS_LABEL[link.cls]} · {link.guardrails.filter((g) => g.severity !== 'info').map((g) => g.label).join(' · ') || 'below auto-link threshold'}
        </div>
      </div>
      <button className="link-btn small" onClick={onInspect}>
        Why?
      </button>
      <button className="mini-btn ok" onClick={() => resolve(link.id, { type: 'link', enquiryId: enq.id })}>
        <Link2 size={12} /> Link here
      </button>
      <button className="mini-btn" onClick={() => resolve(link.id, { type: 'new' })}>
        New enquiry
      </button>
    </div>
  );
}

/* ---------------- Composer (human-approved send) ---------------- */

function Composer({ s, enq, generating, composerRef }: { s: State; enq: Enquiry; generating: boolean; composerRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const d = enq.draft;
  const [reviewed, setReviewed] = useState(false);
  useEffect(() => setReviewed(false), [d?.createdAt]);

  if (!d || (generating && d.source !== undefined && !d.body.trim())) {
    if (generating)
      return (
        <div className="composer">
          <div className="composer-to">
            <Reply size={15} /> <span>{enq.contact.email}</span>
            <span className="cc">Cc&nbsp;&nbsp;Bcc</span>
          </div>
          <div className="skeleton">
            {[100, 100, 100, 100, 100, 70].map((w, i) => (
              <span key={i} style={{ width: `${w}%` }} />
            ))}
          </div>
          <ComposerFooter disabled />
        </div>
      );
    return (
      <div className="composer idle">
        <span className="muted">No reply needed right now. A draft is written when the brand sends something new, and it's never sent without you.</span>
        <button className="btn" onClick={() => regenerateDraft(enq.id)}>
          <Sparkles size={14} /> Draft a reply anyway
        </button>
      </div>
    );
  }

  const guards = draftGuardrails(s, enq, d, d.body);
  const blocked = guards.some((g) => g.severity === 'block');
  const replyEmail = s.emails.find((e) => e.id === d.replyToEmailId);
  const replyThread = replyEmail && s.threads.find((t) => t.id === replyEmail.mailThreadId);
  const pendingLink = guards.find((g) => g.id === 'unconfirmed_link') && replyThread?.linkId;

  return (
    <div className="composer">
      <div className="composer-to">
        <Reply size={15} /> <span>{d.to.email}</span>
        {replyThread && threadsOf(s, enq.id).length > 1 && <span className="muted small">· replying in “{normSubject(replyThread.subject)}”</span>}
        <span className="cc">Cc&nbsp;&nbsp;Bcc</span>
      </div>
      <textarea ref={composerRef} value={d.body} onChange={(e) => editDraft(enq.id, e.target.value)} rows={12} />
      <div className="guard-chips">
        {d.source === 'llm' && <span className="gchip info">Drafted by {d.provider === 'grok' ? 'Grok' : 'Gemini'} · {d.model}</span>}
        {d.source === 'template' && (
          <span className="gchip warn" title={d.error}>
            Template draft (AI unavailable)
          </span>
        )}
        {d.body !== d.generated && d.generated && <span className="gchip">Edited by you</span>}
        {guards.map((g) => (
          <span key={g.id} className={`gchip ${g.severity}`} title={g.detail}>
            {g.label}
          </span>
        ))}
        {pendingLink && (
          <button className="mini-btn ok" onClick={() => resolve(pendingLink, { type: 'link', enquiryId: enq.id })}>
            <Check size={12} /> Confirm link
          </button>
        )}
      </div>
      <ComposerFooter
        disabled={blocked || !reviewed || !d.body.trim()}
        reviewed={reviewed}
        onReviewed={setReviewed}
        onSend={() => sendDraft(enq.id)}
        onRegenerate={() => regenerateDraft(enq.id)}
        onDiscard={() => discardDraft(enq.id)}
        hint={blocked ? 'Fix the blocking checks before sending' : !reviewed ? 'Tick the box to confirm you reviewed it' : undefined}
      />
    </div>
  );
}

function ComposerFooter(p: {
  disabled?: boolean; reviewed?: boolean; onReviewed?: (v: boolean) => void; onSend?: () => void; onRegenerate?: () => void; onDiscard?: () => void; hint?: string;
}) {
  return (
    <div className="composer-foot">
      <button className="send" disabled={p.disabled} onClick={p.onSend} title={p.hint}>
        <Send size={14} /> Send
      </button>
      <button className="icon-btn" title="Regenerate draft" onClick={p.onRegenerate}>
        <Sparkles size={16} />
      </button>
      <button className="icon-btn" title="Formatting">
        <Type size={16} />
      </button>
      <button className="icon-btn" title="Attach">
        <Paperclip size={16} />
      </button>
      <button className="icon-btn" title="Link">
        <Link2 size={16} />
      </button>
      {p.onReviewed && (
        <label className="reviewed">
          <input type="checkbox" checked={!!p.reviewed} onChange={(e) => p.onReviewed!(e.target.checked)} /> I've reviewed this reply
        </label>
      )}
      <span className="spacer" />
      <button className="trash" title="Discard draft" onClick={p.onDiscard}>
        <Trash2 size={15} />
      </button>
    </div>
  );
}
