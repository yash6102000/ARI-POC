import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, Reply, RotateCcw, Send, Server, Trash2 } from 'lucide-react';
import type { Addr, LinkDecision } from '../types';
import { getState, resetState, useAppState } from '../store';
import { clearAllMail, deliverInbound, replayStream } from '../actions';
import { emailsOfThread } from '../engine/select';
import { normSubject } from '../engine/text';
import { SCENARIOS } from '../engine/scenarios';
import { ME } from '../data/seed';
import { longDate, pct, shortDate } from '../lib/format';
import { Badge, Toaster } from '../components/ui';
import { CLS_LABEL, CLS_TONE, STATUS_LABEL } from '../components/LinkInspector';

const PERSONAS: Addr[] = [
  { name: 'Himanshu Pathak', email: 'himanshu@nikeindia.com' },
  { name: 'Riya Mehta', email: 'riya.mehta@nikeindia.com' },
  { name: 'Himanshu Pathak', email: 'himanshu.pathak@gmail.com' },
  { name: 'Arjun Rao', email: 'arjun.rao@nikeindia.com' },
  { name: 'Tanya Kapoor', email: 'tanya.kapoor@spotify.com' },
  { name: 'Megha Rao', email: 'megha@oml.in' },
  { name: 'Aditi Sharma', email: 'aditi@lenskart.com' },
];

interface Form {
  from: Addr;
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
}

const CATEGORIES = [...new Set(SCENARIOS.map((x) => x.category ?? 'Other'))];

// The recipient is always the person signed in to the portal. Only a scenario can address an artist's agency inbox.
const recipientName = (s: { artists: { name: string; inboxes: string[] }[] }, email: string) => {
  const a = s.artists.find((x) => x.inboxes.includes(email));
  return a ? `${a.name} (agency inbox)` : email;
};
const blank = (): Form => ({ from: PERSONAS[0]!, to: ME.email, subject: '', body: '' });

/**
 * A stand-in for a real mailbox. External senders "send" email here and it is
 * delivered into the platform. Platform replies show up here too. No real email leaves the browser.
 */
export default function MailServer() {
  const s = useAppState();
  const [sel, setSel] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [result, setResult] = useState<LinkDecision | 'appended' | null>(null);

  const threads = useMemo(
    () =>
      [...s.threads]
        .map((t) => ({ t, emails: emailsOfThread(s, t.id) }))
        .sort((a, b) => (b.emails.at(-1)?.date ?? '').localeCompare(a.emails.at(-1)?.date ?? '')),
    [s],
  );
  const selected = threads.find((x) => x.t.id === sel);
  const replyTarget = s.emails.find((e) => e.messageId === form.inReplyTo);

  const send = () => {
    if (!form.subject.trim() || !form.body.trim()) return;
    const r = deliverInbound({
      from: form.from,
      to: [form.to === ME.email ? ME : { name: recipientName(s, form.to), email: form.to }],
      subject: form.subject,
      body: form.body,
      inReplyTo: form.inReplyTo,
    });
    setResult(r.link ?? 'appended');
    setForm({ ...blank(), from: form.from });
  };

  // Scenarios are written against the demo enquiries (threads t1, t9…). Without them, building one would crash.
  const demoLoaded = s.threads.some((t) => t.id === 't1');
  const tryBuild = (sc: (typeof SCENARIOS)[number]) => {
    try {
      return sc.build(getState());
    } catch {
      return null;
    }
  };

  // Deliver several scenarios one after another, so later ones see the earlier ones (as real mail would).
  const [bulk, setBulk] = useState<{ running: boolean; done: number; total: number; summary: string } | null>(null);
  const deliverMany = async (ids: string[]) => {
    const counts: Record<string, number> = {};
    setBulk({ running: true, done: 0, total: ids.length, summary: '' });
    for (let i = 0; i < ids.length; i++) {
      const sc = SCENARIOS.find((x) => x.id === ids[i])!;
      // Scenarios reply to the demo enquiries; after "Clear all" or a replay those threads are gone.
      const input = tryBuild(sc);
      if (!input) {
        counts['skipped (needs demo data)'] = (counts['skipped (needs demo data)'] ?? 0) + 1;
        continue;
      }
      const r = deliverInbound(input);
      const k = r.link ? CLS_LABEL[r.link.cls] : 'Appended';
      counts[k] = (counts[k] ?? 0) + 1;
      setBulk({ running: true, done: i + 1, total: ids.length, summary: '' });
      await new Promise((res) => setTimeout(res, 60));
    }
    setBulk({ running: false, done: ids.length, total: ids.length, summary: Object.entries(counts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(' · ') });
    setResult(null);
  };

  const loadScenario = (id: string) => {
    const sc = SCENARIOS.find((x) => x.id === id)!;
    const i = tryBuild(sc);
    if (!i) {
      setBulk({ running: false, done: 0, total: 0, summary: `"${sc.name}" needs the demo data. Click Load demo data first.` });
      return;
    }
    setForm({ from: i.from, to: i.to[0]?.email ?? 'abhishek@oml.in', subject: i.subject, body: i.body, inReplyTo: i.inReplyTo });
    setResult(null);
  };

  const replyTo = (messageId: string) => {
    const e = s.emails.find((x) => x.messageId === messageId)!;
    const from = e.direction === 'outbound' ? e.to[0]! : e.from;
    setForm({ from, to: ME.email, subject: `Re: ${normSubject(e.subject)}`, body: '', inReplyTo: messageId });
    setResult(null);
  };

  const resultEnquiry = result && result !== 'appended' && result.cls !== 'not_enquiry' ? (result.enquiryId ?? result.candidates[0]?.enquiryId) : null;

  return (
    <div className="mail">
      <header className="mail-head">
        <Server size={18} /> <b>Mockmail</b>
        <span className="muted">Local mail server. Nothing here sends real email. Messages go straight into the platform.</span>
        <span className="spacer" />
        <Link to="/leads/enquiries" target="_blank" className="pill">
          Open platform ↗
        </Link>
      </header>

      <div className="mail-grid">
        <aside className="mail-list">
          <div className="mail-list-head">
            <Inbox size={14} /> All conversations ({threads.length})
          </div>
          {threads.map(({ t, emails }) => {
            const last = emails.at(-1);
            const link = s.links.find((l) => l.id === t.linkId);
            return (
              <button key={t.id} className={`mail-item ${sel === t.id ? 'active' : ''}`} onClick={() => setSel(t.id)}>
                <div className="q-top">
                  <b className="ellipsis">{[...new Set(emails.map((e) => e.from.name.split(' ')[0]))].join(', ')}</b>
                  <span className="muted small">{last && shortDate(last.date)}</span>
                </div>
                <div className="small ellipsis">
                  {normSubject(t.subject)} <span className="muted">({emails.length})</span>
                </div>
                {link && (
                  <div className="q-badges">
                    <Badge tone={CLS_TONE[link.cls]}>{CLS_LABEL[link.cls]}</Badge>
                    <Badge>{STATUS_LABEL[link.status]}</Badge>
                  </div>
                )}
              </button>
            );
          })}
        </aside>

        <section className="mail-view">
          {selected ? (
            <>
              <h3>{normSubject(selected.t.subject)}</h3>
              {selected.emails.map((e) => (
                <div key={e.id} className={`mail-msg ${e.direction}`}>
                  <div className="q-top">
                    <span>
                      <b>{e.from.name}</b> <span className="muted small">&lt;{e.from.email}&gt; → {e.to.map((t) => t.email).join(', ')}</span>
                    </span>
                    <span className="muted small">{longDate(e.date)}</span>
                  </div>
                  <div className="muted small mono">Message-ID {e.messageId}{e.inReplyTo ? ` · In-Reply-To ${e.inReplyTo}` : ''}</div>
                  <pre>{e.body}</pre>
                  <button className="mini-btn" onClick={() => replyTo(e.messageId)}>
                    <Reply size={12} /> Reply as {e.direction === 'outbound' ? e.to[0]?.name : e.from.name}
                  </button>
                </div>
              ))}
            </>
          ) : (
            <div className="empty">Pick a conversation to read it or reply in-thread. Or compose a brand-new thread on the right.</div>
          )}
        </section>

        <aside className="mail-compose">
          <h4>Email stream replay</h4>
          <div className="bulk">
            <button className="send alt" disabled={!!bulk?.running} onClick={async () => {
              if (!confirm('Clear all enquiries and replay 29 emails from an empty inbox?')) return;
              await replayStream((done, total) => setBulk({ running: done < total, done, total, summary: done < total ? '' : 'stream replayed. Open the platform: Enquiries, then Review' }));
            }}>
              <RotateCcw size={14} /> Replay email stream from an empty inbox
            </button>
            <button className="send danger" disabled={!!bulk?.running} onClick={() => {
              const st = getState();
              if (!confirm(`Delete all ${st.enquiries.length} enquiries and ${st.emails.length} emails? Artists, brands and settings stay.`)) return;
              clearAllMail();
              setBulk(null);
            }}>
              <Trash2 size={14} /> Clear all mail and enquiries
            </button>
            <span className="small muted">29 emails, 8 real conversations (incl. yash.thakur@copods.co on Nike and on his own offsite), fan mail, phishing and spam.</span>
            {bulk && <span className="small"><b>{bulk.running ? `Delivering ${bulk.done}/${bulk.total}…` : `Done: ${bulk.summary}`}</b></span>}
          </div>

          <h4>Scenarios</h4>
          {!demoLoaded && (
            <div className="bulk notice">
              <span className="small">These scenarios are replies and new threads about the demo enquiries, which are not loaded right now.</span>
              <button className="send alt" onClick={() => confirm('Replace the current mail and enquiries with the demo data?') && (resetState(), setBulk(null))}>
                <RotateCcw size={14} /> Load demo data
              </button>
            </div>
          )}
          <div className="bulk">
            <button className="send" onClick={() => deliverMany(SCENARIOS.map((x) => x.id))} disabled={!!bulk?.running}>
              <Send size={14} /> Deliver all {SCENARIOS.length} scenarios
            </button>
            {bulk && (
              <span className="small muted">
                {bulk.running ? `Delivering ${bulk.done}/${bulk.total}…` : bulk.total ? `Delivered ${bulk.total}: ${bulk.summary}` : bulk.summary}
              </span>
            )}
          </div>
          {CATEGORIES.map((cat) => (
            <div key={cat} className="cat-group">
              <div className="cat-head">
                <span>{cat}</span>
                <button className="link-btn small" disabled={!!bulk?.running} onClick={() => deliverMany(SCENARIOS.filter((x) => x.category === cat).map((x) => x.id))}>
                  send all {SCENARIOS.filter((x) => x.category === cat).length}
                </button>
              </div>
              <div className="scenarios">
                {SCENARIOS.filter((x) => x.category === cat).map((sc) => (
                  <button key={sc.id} className="scenario" onClick={() => loadScenario(sc.id)} title={sc.blurb}>
                    {sc.name}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <h4>Compose as external sender</h4>
          <div className="form">
            <label>
              From
              <select
                value={PERSONAS.findIndex((p) => p.email === form.from.email)}
                onChange={(e) => {
                  const p = PERSONAS[+e.target.value];
                  if (p) setForm({ ...form, from: p });
                }}
              >
                {PERSONAS.map((p, i) => (
                  <option key={i} value={i}>
                    {p.name} &lt;{p.email}&gt;
                  </option>
                ))}
                {!PERSONAS.some((p) => p.email === form.from.email) && <option value={-1}>{form.from.name} &lt;{form.from.email}&gt;</option>}
              </select>
            </label>
            <div className="row2">
              <input value={form.from.name} onChange={(e) => setForm({ ...form, from: { ...form.from, name: e.target.value } })} placeholder="Display name" />
              <input value={form.from.email} onChange={(e) => setForm({ ...form, from: { ...form.from, email: e.target.value } })} placeholder="email@company.com" />
            </div>
            <div className="field-locked">
              <span>To</span>
              <div className="locked-value" title="The recipient is the person signed in to the portal and cannot be changed">
                <b>{form.to === ME.email ? ME.name : recipientName(s, form.to)}</b> &lt;{form.to}&gt;
                <span className="muted small">{form.to === ME.email ? ' · you, signed in to the portal' : ' · agency inbox, set by this scenario'}</span>
              </div>
            </div>
            <div className="thread-mode">
              {form.inReplyTo ? (
                <>
                  <Badge tone="green">Reply in thread</Badge>
                  <span className="muted small ellipsis">to “{replyTarget?.subject}” ({replyTarget?.from.name})</span>
                  <button className="link-btn small" onClick={() => setForm({ ...form, inReplyTo: undefined })}>
                    make it a new thread
                  </button>
                </>
              ) : (
                <>
                  <Badge tone="blue">New thread</Badge>
                  <span className="muted small">no In-Reply-To header, so the platform has to work out where it belongs</span>
                </>
              )}
            </div>
            <label>
              Subject
              <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
            </label>
            <label>
              Body
              <textarea rows={11} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            </label>
            <button className="send" onClick={send} disabled={!form.subject.trim() || !form.body.trim()}>
              <Send size={14} /> Deliver to platform
            </button>
          </div>

          {result && (
            <div className="card result" ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}>
              {result === 'appended' ? (
                <span>Appended to a thread that is still awaiting review. No new decision was made.</span>
              ) : (
                <>
                  <div>
                    <Badge tone={CLS_TONE[result.cls]}>{CLS_LABEL[result.cls]}</Badge>{' '}
                    {result.cls !== 'header_match' && result.cls !== 'not_enquiry' && <span className="muted small">confidence {pct(result.confidence)}</span>}
                  </div>
                  <div className="small">{result.trace.find((t) => t.node === 'Classify' || t.node === 'Header match')?.detail}</div>
                  <div className="row-links">
                    {resultEnquiry && (
                      <Link to={`/leads/enquiries/${resultEnquiry}`} target="_blank">
                        Open enquiry ↗
                      </Link>
                    )}
                    {result.cls !== 'header_match' && (
                      <Link to={`/leads/review?link=${result.id}`} target="_blank">
                        Open in review queue ↗
                      </Link>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
      <Toaster />
    </div>
  );
}
