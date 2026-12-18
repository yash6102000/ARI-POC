import { Fragment, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight } from 'lucide-react';
import type { LinkClass, LinkDecision, LinkStatus, State } from '../types';
import { longDate, pct } from '../lib/format';
import { Badge, ScoreBar } from './ui';

export const CLS_LABEL: Record<LinkClass, string> = {
  header_match: 'Same thread (headers)',
  auto_link: 'Auto-linked',
  review: 'Needs review',
  new_enquiry: 'New enquiry',
  not_enquiry: 'Not an enquiry',
};
export const CLS_TONE: Record<LinkClass, 'green' | 'orange' | 'yellow' | 'blue' | 'neutral'> = {
  header_match: 'green',
  auto_link: 'orange',
  review: 'yellow',
  new_enquiry: 'blue',
  not_enquiry: 'neutral',
};
export const STATUS_LABEL: Record<LinkStatus, string> = {
  auto: 'Deterministic',
  pending: 'Awaiting human',
  confirmed: 'Confirmed',
  overridden: 'Overridden',
  ignored: 'Ignored',
};

export function LinkInspector({ s, link }: { s: State; link: LinkDecision }) {
  const email = s.emails.find((e) => e.id === link.emailId);
  const [open, setOpen] = useState<string | null>(link.candidates[0]?.enquiryId ?? null);
  const enqTitle = (id: string | null) => s.enquiries.find((e) => e.id === id)?.title ?? '—';
  const x = link.extracted;
  const artistName = (id: string) => s.artists.find((a) => a.id === id)?.name ?? id;

  return (
    <div className="inspector">
      {email && (
        <div className="insp-email">
          <div className="insp-email-head">
            <b>{email.from.name}</b> &lt;{email.from.email}&gt; <span className="muted">· {longDate(email.date)}</span>
          </div>
          <div className="insp-subject">{email.subject}</div>
          <pre className="insp-body">{email.body}</pre>
        </div>
      )}

      <div className="insp-row">
        <Badge tone={CLS_TONE[link.cls]}>{CLS_LABEL[link.cls]}</Badge>
        <Badge>{STATUS_LABEL[link.status]}</Badge>
        {link.cls !== 'header_match' && link.cls !== 'not_enquiry' && (
          <span className="muted">
            confidence <b>{pct(link.confidence)}</b> · margin <b>{pct(link.margin)}</b> to #2
          </span>
        )}
        {link.resolution && <span className="muted">→ resolved: {link.resolution.type} {link.resolution.enquiryId ? `· ${enqTitle(link.resolution.enquiryId)}` : ''}</span>}
      </div>

      {link.resolved && (
        <>
          <h4>Resolved</h4>
          <div className="resolved">
            <span className="muted">Who</span>
            <span>{link.resolved.identity}</span>
            <span className="muted">Company</span>
            <span>
              <b>{link.resolved.brand ?? '—'}</b> <span className="muted">· {link.resolved.brandVia}</span>
            </span>
            <span className="muted">Artist</span>
            <span>
              <b>{s.artists.find((a) => a.id === link.resolved!.artistId)?.name ?? '—'}</b> <span className="muted">· {link.resolved.artistVia}</span>
            </span>
          </div>
        </>
      )}

      <h4>Pipeline</h4>
      <div className="pipeline">
        {link.trace.map((t, i) => (
          <Fragment key={i}>
            {i > 0 && <ArrowRight size={12} className="muted" />}
            <span className={`node ${t.status}`} title={t.detail}>
              {t.node}
            </span>
          </Fragment>
        ))}
      </div>
      <ul className="trace">
        {link.trace.map((t, i) => (
          <li key={i}>
            <span className={`dot ${t.status}`} />
            <b>{t.node}</b> <span className="muted">{t.detail}</span>
          </li>
        ))}
      </ul>

      <h4>Extracted signals</h4>
      <div className="signals">
        <span>sender <b>{x.sender.email}</b></span>
        {x.forwardedBy && <span>forwarded by <b>{x.forwardedBy.email}</b></span>}
        <span>domain <b>{x.domain}</b></span>
        <span>artists <b>{x.artists.map(artistName).join(', ') || '—'}</b></span>
        <span>brands <b>{x.brands.join(', ') || '—'}</b></span>
        <span>amounts <b>{x.amounts.map((a) => '₹' + a.toLocaleString('en-IN')).join(', ') || '—'}</b></span>
        <span>deliverables <b>{x.deliverables.join(', ') || '—'}</b></span>
        <span>phones <b>{x.phones.join(', ') || '—'}</b></span>
        <span>quoted history <b>{x.hasQuote ? 'yes' : 'no'}</b></span>
        {!!x.fuzzyArtists?.length && <span>typo-matched <b>{x.fuzzyArtists.join(', ')}</b></span>}
        {x.autoReply && <span>auto-reply <b>yes</b></span>}
        {x.newIntent && <span>new-brief language <b>yes</b></span>}
      </div>

      {link.guardrails.length > 0 && (
        <>
          <h4>Guardrails</h4>
          <ul className="guards">
            {link.guardrails.map((g, i) => (
              <li key={i} className={g.severity}>
                <b>{g.label}</b> <span>{g.detail}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {link.candidates.length > 0 && (
        <>
          <h4>Ranked candidates</h4>
          <table className="cands">
            <tbody>
              {link.candidates.map((c, i) => (
                <Fragment key={c.enquiryId}>
                  <tr className="cand-row" onClick={() => setOpen(open === c.enquiryId ? null : c.enquiryId)}>
                    <td className="muted">#{i + 1}</td>
                    <td>
                      {open === c.enquiryId ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {enqTitle(c.enquiryId)}
                    </td>
                    <td style={{ width: 140 }}>
                      <ScoreBar value={c.score} tone={c.score >= s.settings.autoLinkThreshold ? 'ok' : c.score >= s.settings.reviewThreshold ? 'warn' : 'bad'} />
                    </td>
                    <td className="num">{pct(c.score)}</td>
                    <td className="muted">{c.strongSignals} strong</td>
                  </tr>
                  {open === c.enquiryId && (
                    <tr>
                      <td />
                      <td colSpan={4}>
                        <table className="features">
                          <thead>
                            <tr>
                              <th>Feature</th>
                              <th>Weight</th>
                              <th>Value</th>
                              <th>+Score</th>
                              <th>Why</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...c.features, ...c.penalties].map((f) => (
                              <tr key={f.key} className={f.contribution < 0 ? 'neg' : f.contribution > 0 ? 'pos' : 'zero'}>
                                <td>{f.label}</td>
                                <td className="num">{f.weight}</td>
                                <td className="num">{f.value}</td>
                                <td className="num">{f.contribution > 0 ? '+' : ''}{f.contribution.toFixed(3)}</td>
                                <td className="muted">{f.detail}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Thresholds: auto-link ≥ {pct(s.settings.autoLinkThreshold)} with margin ≥ {pct(s.settings.minMargin)} and ≥ 2 strong signals. Review ≥ {pct(s.settings.reviewThreshold)}. Anything lower becomes a new enquiry.
          </p>
        </>
      )}
    </div>
  );
}
