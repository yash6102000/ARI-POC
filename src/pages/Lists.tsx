import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, GitMerge, Link2, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import type { EnquiryStatus, Settings } from '../types';
import { resetState, update, useAppState } from '../store';
import { artistOf, brandOf, byDate, emailsOfThread, sortedEnquiries, threadsOf } from '../engine/select';
import { assess } from '../engine/assist';
import { acceptAllSuggestions, aiJudge, clearAllMail, resolve, useBusy } from '../actions';
import { llmStatus } from '../lib/llm';
import { inr, longDate, pct, shortDate } from '../lib/format';
import { Avatar, Badge, artistColor } from '../components/ui';
import { CLS_LABEL, CLS_TONE, LinkInspector, STATUS_LABEL } from '../components/LinkInspector';

const TONE: Record<EnquiryStatus, 'yellow' | 'green' | 'red' | 'blue' | 'neutral'> = {
  new: 'blue', negotiation: 'yellow', accepted: 'green', rejected: 'red', archived: 'neutral',
};

export function EnquiryList({ filter, title }: { filter?: EnquiryStatus; title: string }) {
  const s = useAppState();
  const nav = useNavigate();
  const rows = sortedEnquiries(s).filter((e) => (filter ? e.status === filter : e.status !== 'archived' && e.status !== 'rejected'));
  return (
    <div className="page">
      <div className="page-head">
        <h2>{title}</h2>
        <span className="muted">{rows.length} enquiries</span>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Enquiry</th>
            <th>Contact</th>
            <th>Status</th>
            <th>Threads</th>
            <th>Last offer</th>
            <th>Updated</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const artist = artistOf(s, e);
            const brand = brandOf(s, e);
            const threads = threadsOf(s, e.id);
            const emailCount = threads.reduce((n, t) => n + emailsOfThread(s, t.id).length, 0);
            const pending = s.links.filter((l) => l.status === 'pending' && (l.enquiryId === e.id || (l.cls === 'review' && l.candidates[0]?.enquiryId === e.id))).length;
            const a = assess(s, e);
            const last = [...e.offers].sort(byDate).at(-1);
            return (
              <tr key={e.id} onClick={() => nav(`/leads/enquiries/${e.id}`)} className="clickable">
                <td>
                  <div className="cell-title">
                    <Avatar name={artist?.name ?? '?'} color={artist ? artistColor(artist.hue) : undefined} size={26} />
                    <div>
                      <div>{e.title}</div>
                      <div className="muted small">
                        {brand?.name ?? e.brandName} · {artist?.name ?? 'Artist not identified'}
                        {e.tags.includes('Low signal') && <> · <Badge tone="red">Low signal</Badge></>}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="muted">{e.contact.email}</td>
                <td>
                  <Badge tone={TONE[e.status]}>{e.status}</Badge> {a.yourMove && <Badge tone="orange">Your move</Badge>}
                </td>
                <td>
                  <div className="thread-cell">
                    <span className="thread-dots" title={threads.map((t) => t.subject).join('\n')}>
                      {threads.map((t) => (
                        <i key={t.id} className={t.linkId ? 'linked' : ''} />
                      ))}
                    </span>
                    <span>
                      {threads.length} thread{threads.length === 1 ? '' : 's'} · {emailCount} email{emailCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  {threads.length > 1 && <div className="muted small">+{threads.length - 1} started as a new email</div>}
                  {pending > 0 && <Badge tone="orange">{pending} to review</Badge>}
                </td>
                <td>{last ? `${last.by === 'brand' ? brand?.short ?? 'Brand' : 'You'} · ${inr(last.amount)}` : '—'}</td>
                <td className="muted">{shortDate(e.updatedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && <div className="empty">Nothing here.</div>}
    </div>
  );
}

export function ReviewQueue() {
  const s = useAppState();
  const [params, setParams] = useSearchParams();
  const [showAll, setShowAll] = useState(false);
  const links = [...s.links].reverse().filter((l) => (showAll ? l.cls !== 'header_match' : l.status === 'pending'));
  const sel = s.links.find((l) => l.id === params.get('link')) ?? links[0];
  const pendingLinks = s.links.filter((l) => l.status === 'pending' && l.cls !== 'header_match');
  const pendingCount = pendingLinks.length;
  const heldCount = pendingLinks.filter((l) => l.guardrails.some((g) => g.severity === 'block')).length;
  const enqTitle = (id?: string | null) => s.enquiries.find((e) => e.id === id)?.title ?? '—';

  return (
    <div className="page split">
      <div className="split-list">
        <div className="page-head">
          <h2>Review queue</h2>
          {pendingCount > 0 && (
            <button
              className="btn primary small-btn"
              disabled={pendingCount === heldCount}
              onClick={() =>
                confirm(
                  `File all ${pendingCount} pending emails where the AI suggests?${heldCount ? `\n\n${heldCount} blocked for security (lookalike domain or bank-detail change) will stay here for you.` : ''}`,
                ) && acceptAllSuggestions()
              }
            >
              <Check size={14} /> Accept all ({pendingCount - heldCount})
            </button>
          )}
          <label className="small muted">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> show resolved
          </label>
        </div>
        <p className="muted small">
          Every new email thread the AI could not tie to an enquiry by headers lands here. Nothing is merged, split or replied to until a person decides.
        </p>
        {!links.length && (
          <div className="empty block">
            <p>Nothing to review.</p>
            <p className="small">
              Open the <a href="/mail" target="_blank" rel="noreferrer">mock mail server</a> and send a scenario such as <b>Colleague from the same company</b>{' '}
              or <b>Same person, personal Gmail</b>. Emails the AI isn't sure about will show up here.
            </p>
          </div>
        )}
        {links.map((l) => {
          const e = s.emails.find((x) => x.id === l.emailId);
          return (
            <button key={l.id} className={`q-item ${sel?.id === l.id ? 'active' : ''}`} onClick={() => setParams({ link: l.id })}>
              <div className="q-top">
                <b>{e?.from.name}</b>
                <span className="muted small">{e && shortDate(e.date)}</span>
              </div>
              <div className="small">{e?.subject}</div>
              <div className="q-badges">
                <Badge tone={CLS_TONE[l.cls]}>{CLS_LABEL[l.cls]}</Badge>
                <Badge>{STATUS_LABEL[l.status]}</Badge>
                {l.cls !== 'not_enquiry' && <span className="muted small">{pct(l.confidence)}</span>}
              </div>
            </button>
          );
        })}
      </div>
      <div className="split-detail">
        {sel ? (
          <>
            {sel.status === 'pending' && (
              <div className="decide">
                <div className="decide-title">Decide where this email belongs</div>
                {sel.guardrails
                  .filter((g) => g.severity === 'block')
                  .map((g) => (
                    <div key={g.id} className="decide-block">
                      {g.label}: {g.detail}
                    </div>
                  ))}
                {sel.cls === 'not_enquiry' && (
                  <p className="small muted">
                    Looks like fan mail or a greeting, so it was kept out of every enquiry. Confirm, or file it if it is really about business.
                  </p>
                )}
                <div className="decide-actions">
                  {sel.cls === 'not_enquiry' && (
                    <button className="btn primary" onClick={() => resolve(sel.id, { type: 'ignore' })}>
                      <Check size={14} /> Confirm: not an enquiry
                    </button>
                  )}
                  {sel.candidates.slice(0, 3).map((c, i) => (
                    <button key={c.enquiryId} className={`btn ${i === 0 && sel.cls !== 'new_enquiry' && sel.cls !== 'not_enquiry' ? 'primary' : ''}`} onClick={() => resolve(sel.id, { type: 'link', enquiryId: c.enquiryId })}>
                      <Link2 size={14} /> Link to {enqTitle(c.enquiryId)} <span className="muted">({pct(c.score)})</span>
                    </button>
                  ))}
                  <button className={`btn ${sel.cls === 'new_enquiry' ? 'primary' : ''}`} onClick={() => resolve(sel.id, { type: 'new' })}>
                    <Plus size={14} /> {sel.cls === 'new_enquiry' ? 'Confirm as new enquiry' : 'Create new enquiry'}
                  </button>
                  {sel.cls !== 'not_enquiry' && (
                    <button className="btn" onClick={() => resolve(sel.id, { type: 'ignore' })}>
                      <Trash2 size={14} /> Not an enquiry
                    </button>
                  )}
                </div>
              </div>
            )}
            {sel.status !== 'pending' && sel.resolution?.enquiryId && (
              <div className="decide done">
                <Check size={14} /> Resolved: <Link to={`/leads/enquiries/${sel.resolution.enquiryId}`}>{enqTitle(sel.resolution.enquiryId)}</Link>
              </div>
            )}
            <AiOpinionCard s={s} linkId={sel.id} />
            <LinkInspector key={sel.id} s={s} link={sel} />
          </>
        ) : (
          <div className="empty">
            <GitMerge size={20} /> Select an item
          </div>
        )}
      </div>
    </div>
  );
}

export function Outbox() {
  const s = useAppState();
  const sent = s.emails.filter((e) => e.sentViaPlatform).sort(byDate).reverse();
  return (
    <div className="page">
      <div className="page-head">
        <h2>Outbox</h2>
        <span className="muted">Human-approved replies, delivered through the mock mail server</span>
      </div>
      {!sent.length && <div className="empty">Nothing sent from the platform yet.</div>}
      {sent.map((e) => {
        const t = s.threads.find((x) => x.id === e.mailThreadId);
        return (
          <div key={e.id} className="card">
            <div className="q-top">
              <b>To {e.to.map((x) => x.email).join(', ')}</b>
              <span className="muted small">{longDate(e.date)}</span>
            </div>
            <div className="small">{e.subject}</div>
            <pre className="insp-body">{e.body}</pre>
            {t?.enquiryId && <Link to={`/leads/enquiries/${t.enquiryId}`}>Open enquiry →</Link>}
          </div>
        );
      })}
    </div>
  );
}

export function AllEmails() {
  const s = useAppState();
  const threads = [...s.threads].sort((a, b) => (emailsOfThread(s, b.id).at(-1)?.date ?? '').localeCompare(emailsOfThread(s, a.id).at(-1)?.date ?? ''));
  return (
    <div className="page">
      <div className="page-head">
        <h2>All Emails</h2>
        <span className="muted">{s.threads.length} mail threads · {s.emails.length} messages</span>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Thread</th>
            <th>Messages</th>
            <th>Enquiry</th>
            <th>How it was linked</th>
          </tr>
        </thead>
        <tbody>
          {threads.map((t) => {
            const ems = emailsOfThread(s, t.id);
            const link = s.links.find((l) => l.id === t.linkId);
            const enq = s.enquiries.find((e) => e.id === t.enquiryId);
            return (
              <tr key={t.id}>
                <td>
                  <div>{t.subject}</div>
                  <div className="muted small">{[...new Set(ems.map((e) => e.from.email))].join(', ')}</div>
                </td>
                <td>{ems.length}</td>
                <td>{enq ? <Link to={`/leads/enquiries/${enq.id}`}>{enq.title}</Link> : <span className="muted">Unassigned</span>}</td>
                <td>
                  {link ? (
                    <Link to={`/leads/review?link=${link.id}`}>
                      <Badge tone={CLS_TONE[link.cls]}>{CLS_LABEL[link.cls]}</Badge> <Badge>{STATUS_LABEL[link.status]}</Badge>
                    </Link>
                  ) : (
                    <span className="muted small">Original thread</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function SettingsPage() {
  const s = useAppState();
  const set = (patch: Partial<Settings>) => update((st) => void (st.settings = { ...st.settings, ...patch }));
  return (
    <div className="page narrow">
      <div className="page-head">
        <h2>Settings</h2>
      </div>
      <div className="card form">
        <label>
          Internal domains <span className="muted small">(your own org, e.g. copods.co, never treated as a brand signal)</span>
          <input value={s.settings.internalDomains.join(', ')} onChange={(e) => set({ internalDomains: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
        </label>
        <label>
          Free-mail domains <span className="muted small">(no org signal)</span>
          <input value={s.settings.freemailDomains.join(', ')} onChange={(e) => set({ freemailDomains: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
        </label>
        <Threshold label="Auto-link threshold" value={s.settings.autoLinkThreshold} onChange={(v) => set({ autoLinkThreshold: v })} />
        <Threshold label="Review threshold" value={s.settings.reviewThreshold} onChange={(v) => set({ reviewThreshold: v })} />
        <Threshold label="Minimum margin over #2" value={s.settings.minMargin} onChange={(v) => set({ minMargin: v })} max={0.5} />
        <p className="muted small">Thresholds apply to new incoming mail. Check their effect on the <Link to="/evals">Evals</Link> page first.</p>
      </div>
      <div className="card danger-zone">
        <div className="danger-row">
          <div>
            <b>Clear all mail and enquiries</b>
            <p className="muted small">
              Deletes {s.enquiries.length} enquiries and {s.emails.length} emails, including sent replies and the review queue. Artists, brands and these settings stay.
            </p>
          </div>
          <button
            className="btn danger"
            disabled={!s.enquiries.length && !s.emails.length}
            onClick={() => confirm(`Delete all ${s.enquiries.length} enquiries and ${s.emails.length} emails? This cannot be undone.`) && clearAllMail()}
          >
            <Trash2 size={14} /> Clear all
          </button>
        </div>
        <div className="danger-row">
          <div>
            <b>Reset demo data</b>
            <p className="muted small">Replaces everything with the original demo enquiries and settings.</p>
          </div>
          <button className="btn" onClick={() => confirm('Reset all demo data?') && resetState()}>
            <RotateCcw size={14} /> Reset demo data
          </button>
        </div>
      </div>
    </div>
  );
}

export function Threshold({ label, value, onChange, max = 1 }: { label: string; value: number; onChange: (v: number) => void; max?: number }) {
  return (
    <label className="threshold">
      <span>
        {label} <b>{pct(value)}</b>
      </span>
      <input type="range" min={0} max={max} step={0.01} value={value} onChange={(e) => onChange(+e.target.value)} />
    </label>
  );
}

const VERDICT: Record<string, string> = { same_conversation: 'Same conversation', new_enquiry: 'A new enquiry', unsure: 'Unsure' };

/** Gemini's second opinion. Advisory only: the rules decide, a person confirms. */
function AiOpinionCard({ s, linkId }: { s: ReturnType<typeof useAppState>; linkId: string }) {
  const link = s.links.find((l) => l.id === linkId)!;
  const busy = useBusy(`judge:${linkId}`);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    void llmStatus().then((st) => setEnabled(st.enabled));
  }, []);
  useEffect(() => {
    // Fan mail / greetings are settled by rule; asking the model would only spend quota.
    if (enabled && link.status === 'pending' && !link.ai && link.cls !== 'not_enquiry') void aiJudge(linkId);
  }, [enabled, linkId, link.status, !!link.ai]);
  if (enabled === false) return <div className="ai-opinion small muted">AI second opinion is off (set GEMINI_API_KEY or XAI_API_KEY in .env.local).</div>;
  const ai = link.ai;
  const title = (id: string | null) => s.enquiries.find((e) => e.id === id)?.title;
  const rulesTarget = link.cls === 'new_enquiry' ? null : link.enquiryId ?? link.candidates[0]?.enquiryId ?? null;
  const agrees = ai && !ai.error && ((ai.verdict === 'same_conversation' && ai.enquiryId === rulesTarget) || (ai.verdict === 'new_enquiry' && link.cls === 'new_enquiry'));
  return (
    <div className="ai-opinion">
      <h5>
        <Sparkles size={14} /> AI second opinion
        {ai?.model && <span className="muted small">· {ai.provider === 'grok' ? 'Grok' : 'Gemini'} · {ai.model}</span>}
        <span className="spacer" />
        <button className="link-btn small" onClick={() => aiJudge(linkId)} disabled={busy}>
          {busy ? 'Asking…' : ai ? 'Ask again' : 'Ask'}
        </button>
      </h5>
      {busy && !ai && <div className="small muted">Reading the email and the candidate conversations…</div>}
      {ai?.error && <div className="small warn-text">AI unavailable: {ai.error}</div>}
      {ai && !ai.error && (
        <>
          <div className="small">
            <b>{VERDICT[ai.verdict]}</b>
            {ai.enquiryId && <> → {title(ai.enquiryId)}</>} · {ai.confidence} confidence ·{' '}
            {agrees ? <Badge tone="green">agrees with the rules</Badge> : <Badge tone="yellow">differs from the rules: look closely</Badge>}
          </div>
          {ai.reasons.length > 0 && (
            <ul>
              {ai.reasons.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
          {ai.redFlags.length > 0 && (
            <ul className="flags">
              {ai.redFlags.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
          <div className="small muted" style={{ marginTop: 6 }}>Advice only. Nothing is linked until you click.</div>
        </>
      )}
    </div>
  );
}
