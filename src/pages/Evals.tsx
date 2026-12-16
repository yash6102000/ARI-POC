import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Settings } from '../types';
import { useAppState } from '../store';
import { evaluate, evaluateGrounding, sweep } from '../engine/evals';
import { WEIGHTS, PENALTIES } from '../engine/linker';
import { pct } from '../lib/format';
import { Badge } from '../components/ui';
import { CLS_LABEL, CLS_TONE, LinkInspector } from '../components/LinkInspector';
import { Threshold } from './Lists';
import { seed } from '../data/seed';
import { EVAL_BASE } from '../engine/evals';
import llmResults from '../llm/llm-eval-results.json';
import { simulate } from '../engine/simulate';
import { TRUTH_LABEL } from '../data/stream';

export default function Evals() {
  const live = useAppState();
  const [cfg, setCfg] = useState<Pick<Settings, 'autoLinkThreshold' | 'reviewThreshold' | 'minMargin'>>({
    autoLinkThreshold: live.settings.autoLinkThreshold,
    reviewThreshold: live.settings.reviewThreshold,
    minMargin: live.settings.minMargin,
  });
  const report = useMemo(() => evaluate(cfg), [cfg]);
  const curve = useMemo(() => sweep({ reviewThreshold: cfg.reviewThreshold, minMargin: cfg.minMargin }), [cfg.reviewThreshold, cfg.minMargin]);
  const evalState = useMemo(() => {
    const s = seed(EVAL_BASE);
    s.settings = { ...s.settings, ...cfg };
    return s;
  }, [cfg]);
  const [open, setOpen] = useState<string | null>(null);
  const ground = useMemo(() => evaluateGrounding(), []);

  // Production feedback: what humans did with live decisions.
  const resolved = live.links.filter((l) => l.status !== 'pending' && l.status !== 'auto');
  const overridden = resolved.filter((l) => l.status === 'overridden');

  const tiles = [
    { label: 'Accuracy', value: pct(report.accuracy), tone: report.accuracy >= 0.9 ? 'ok' : 'warn' },
    { label: 'Unsafe auto-links', value: String(report.unsafe), tone: report.unsafe === 0 ? 'ok' : 'bad', hint: 'Must be 0' },
    { label: 'Link precision', value: pct(report.linkPrecision), tone: report.linkPrecision === 1 ? 'ok' : 'bad' },
    { label: 'Link recall', value: pct(report.linkRecall), tone: report.linkRecall >= 0.8 ? 'ok' : 'warn' },
    { label: 'Missed links', value: String(report.missed), tone: report.missed === 0 ? 'ok' : 'warn' },
    { label: 'Human review load', value: pct(report.reviewRate), tone: report.reviewRate <= 0.5 ? 'ok' : 'warn' },
    { label: 'Artist detected', value: pct(report.artistAccuracy), tone: report.artistAccuracy === 1 ? 'ok' : 'warn' },
    { label: 'Company detected', value: pct(report.brandAccuracy), tone: report.brandAccuracy === 1 ? 'ok' : 'warn' },
    { label: 'Draft groundedness', value: pct(ground.rate), tone: ground.rate === 1 ? 'ok' : 'bad', hint: `${ground.cases.length} drafts checked` },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h2>Thread-linking evals</h2>
        <span className="muted">
          {report.cases.length} labelled scenarios, replayed against a fixed seed. The same suite runs in CI (<code>npm test</code>).
        </span>
      </div>

      <div className="tiles">
        {tiles.map((t) => (
          <div key={t.label} className={`tile ${t.tone}`}>
            <div className="tile-label">{t.label}</div>
            <div className="tile-value">{t.value}</div>
            {t.hint && <div className="muted small">{t.hint}</div>}
          </div>
        ))}
      </div>

      <div className="evals-grid">
        <div className="card">
          <h4>Thresholds (try them here before applying them in Settings)</h4>
          <Threshold label="Auto-link" value={cfg.autoLinkThreshold} onChange={(v) => setCfg({ ...cfg, autoLinkThreshold: v })} />
          <Threshold label="Review" value={cfg.reviewThreshold} onChange={(v) => setCfg({ ...cfg, reviewThreshold: v })} />
          <Threshold label="Min margin" value={cfg.minMargin} onChange={(v) => setCfg({ ...cfg, minMargin: v })} max={0.5} />
          <h4>Auto-link threshold sweep</h4>
          <table className="sweep">
            <thead>
              <tr>
                <th>Threshold</th>
                <th>Auto</th>
                <th>Review</th>
                <th>Accuracy</th>
                <th>Unsafe</th>
              </tr>
            </thead>
            <tbody>
              {curve.map((r) => (
                <tr key={r.threshold} className={Math.abs(r.threshold - cfg.autoLinkThreshold) < 0.025 ? 'current' : ''}>
                  <td className="num">{r.threshold.toFixed(2)}</td>
                  <td>
                    <span className="hbar" style={{ width: `${r.autoRate * 80}px` }} /> {pct(r.autoRate)}
                  </td>
                  <td className="num">{pct(r.reviewRate)}</td>
                  <td className="num">{pct(r.accuracy)}</td>
                  <td className={`num ${r.unsafe ? 'bad-text' : ''}`}>{r.unsafe}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Lower thresholds auto-link more emails, which saves review time, but at some point they start merging the wrong threads. Pick the lowest
            threshold where Unsafe is still 0.
          </p>
        </div>

        <div className="card">
          <h4>Scoring model</h4>
          <table className="sweep">
            <tbody>
              {Object.entries(WEIGHTS).map(([k, w]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>
                    <span className="hbar" style={{ width: `${w * 300}px` }} />
                  </td>
                  <td className="num">{w}</td>
                </tr>
              ))}
              {Object.entries(PENALTIES).map(([k, w]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>
                    <span className="hbar neg" style={{ width: `${-w * 300}px` }} />
                  </td>
                  <td className="num">{w}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>Production feedback</h4>
          <p className="small">
            {resolved.length} live decisions reviewed by humans · <b>{overridden.length}</b> overridden
            {resolved.length ? ` (${pct(overridden.length / resolved.length)})` : ''}.
          </p>
          <p className="muted small">
            Each override is a labelled example. Add it to <code>engine/scenarios.ts</code> so the regression suite grows from real mistakes.
          </p>
          {overridden.map((l) => {
            const e = live.emails.find((x) => x.id === l.emailId);
            return (
              <div key={l.id} className="small">
                • “{e?.subject}”: predicted {CLS_LABEL[l.cls]}, the human chose {l.resolution?.type}
              </div>
            );
          })}
        </div>
      </div>

      <table className="table">
        <thead>
          <tr>
            <th />
            <th>Category</th>
            <th>Scenario</th>
            <th>Expected</th>
            <th>Predicted</th>
            <th>Confidence</th>
            <th>Artist · Company</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {report.cases.map((c) => (
            <Fragment key={c.scenario.id}>
              <tr className="clickable" onClick={() => setOpen(open === c.scenario.id ? null : c.scenario.id)}>
                <td>{open === c.scenario.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                <td>
                  <Badge>{c.scenario.category}</Badge>
                </td>
                <td>
                  <div>{c.scenario.name}</div>
                  <div className="muted small">{c.scenario.blurb}</div>
                </td>
                <td className="small">
                  {c.scenario.expect.cls.map((x) => CLS_LABEL[x]).join(' or ')}
                  {c.scenario.expect.enquiryId ? ` → ${c.scenario.expect.enquiryId}` : ' (no existing enquiry)'}
                </td>
                <td>
                  <Badge tone={CLS_TONE[c.decision.cls]}>{CLS_LABEL[c.decision.cls]}</Badge>
                  <span className="muted small"> {c.target ?? ''}</span>
                </td>
                <td className="num">{c.decision.cls === 'header_match' ? '—' : pct(c.decision.confidence)}</td>
                <td className="small" title={`${c.decision.resolved?.artistVia}\n${c.decision.resolved?.brandVia}`}>
                  <span className={c.artistOk === false ? 'bad-text' : ''}>{evalState.artists.find((a) => a.id === c.decision.resolved?.artistId)?.name ?? '—'}</span>
                  {' · '}
                  <span className={c.brandOk === false ? 'bad-text' : ''}>{c.decision.resolved?.brand ?? '—'}</span>
                  <div className="muted">{c.decision.resolved?.artistVia.split(':')[0]}</div>
                </td>
                <td>{c.unsafe ? <Badge tone="red">UNSAFE</Badge> : c.pass ? <Badge tone="green">pass</Badge> : <Badge tone="yellow">fail</Badge>}</td>
              </tr>
              {open === c.scenario.id && (
                <tr>
                  <td />
                  <td colSpan={7}>
                    <LinkInspector s={evalState} link={c.decision} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>

      <StreamReplaySection />

      <LlmEvalSection />

      <div className="page-head" style={{ marginTop: 28 }}>
        <h2>Draft groundedness</h2>
        <span className="muted">
          Every ₹ figure and date in a generated draft must come from the enquiry's emails, offers, rate card or the computed counter. If one doesn't,
          sending is blocked.
        </span>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Draft written for</th>
            <th>Figures checked</th>
            <th>Unsupported</th>
          </tr>
        </thead>
        <tbody>
          {ground.cases.map((g, i) => (
            <tr key={i}>
              <td className="small">{g.label}</td>
              <td className="num">{g.amounts}</td>
              <td>{g.ungrounded.length ? <Badge tone="red">{g.ungrounded.join(', ')}</Badge> : <Badge tone="green">none</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type LlmCase = { id: string; name: string; category?: string; rules: string; verdict: string; enquiryId: string | null; confidence: string; correct: boolean; wrongMerge: boolean; reasons: string[] };
type LlmResults = {
  ran: boolean;
  ranAt?: string;
  model?: string;
  judge?: { n: number; completed?: number; correctOfCompleted?: number; wrongMerges: number; errors: number; reviewCases: number; reviewHelped: number; cases: LlmCase[] };
  drafts?: { n: number; completed?: number; grounded: number };
};

/** Results of `npm run eval:llm`: the real Gemini API on the same scenarios. */
function LlmEvalSection() {
  const r = llmResults as LlmResults;
  if (!r.ran || !r.judge || !r.drafts)
    return (
      <div className="card" style={{ marginTop: 20 }}>
        <h4>Gemini evaluation</h4>
        <p className="small muted">Not run yet. Run <code>npm run eval:llm</code> (calls the real Gemini API).</p>
      </div>
    );
  const j = r.judge;
  const done = j.completed ?? j.n - j.errors;
  const ok = j.correctOfCompleted ?? j.cases.filter((c) => c.correct).length;
  const dDone = r.drafts.completed ?? r.drafts.n;
  return (
    <>
      <div className="page-head" style={{ marginTop: 28 }}>
        <h2>Gemini evaluation</h2>
        <span className="muted">
          Real API · {r.model} · {r.ranAt ? new Date(r.ranAt).toLocaleString() : ''}
        </span>
      </div>
      <div className="tiles">
        <div className={`tile ${ok === done ? 'ok' : 'warn'}`}>
          <div className="tile-label">Second opinion correct</div>
          <div className="tile-value">
            {ok}/{done}
          </div>
          <div className="muted small">{j.errors ? `${j.errors} calls hit the free-tier quota` : 'all calls completed'}</div>
        </div>
        <div className={`tile ${j.wrongMerges === 0 ? 'ok' : 'bad'}`}>
          <div className="tile-label">Wrong merges suggested</div>
          <div className="tile-value">{j.wrongMerges}</div>
          <div className="muted small">Must be 0</div>
        </div>
        <div className="tile ok">
          <div className="tile-label">Review items settled</div>
          <div className="tile-value">
            {j.reviewHelped}/{j.reviewCases}
          </div>
          <div className="muted small">correct, high confidence</div>
        </div>
        <div className={`tile ${r.drafts.grounded === dDone ? 'ok' : 'bad'}`}>
          <div className="tile-label">Gemini drafts grounded</div>
          <div className="tile-value">
            {r.drafts.grounded}/{dDone}
          </div>
          <div className="muted small">{r.drafts.n - dDone ? `${r.drafts.n - dDone} not completed (quota)` : 'all completed'}</div>
        </div>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Category</th>
            <th>Scenario</th>
            <th>Rules</th>
            <th>Gemini</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {j.cases.map((c) => (
            <tr key={c.id} title={c.reasons.join('\n')}>
              <td>
                <Badge>{c.category}</Badge>
              </td>
              <td className="small">{c.name}</td>
              <td className="small">{c.rules}</td>
              <td className="small">
                {c.verdict === 'error' ? <span className="muted">not run (quota)</span> : <>{c.verdict.replace('_', ' ')} {c.enquiryId ?? ''} · {c.confidence}</>}
              </td>
              <td>{c.verdict === 'error' ? '—' : c.wrongMerge ? <Badge tone="red">wrong merge</Badge> : c.correct ? <Badge tone="green">correct</Badge> : <Badge tone="yellow">miss</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const VERDICT_TONE: Record<string, 'green' | 'yellow' | 'red' | 'blue'> = {
  correct: 'green', 'suggested-correct': 'green', held: 'blue', 'wrong-attach': 'red', 'wrong-suggestion': 'yellow', duplicate: 'red',
};

/** 27 emails replayed from an empty inbox, graded against the true conversation of each. */
function StreamReplaySection() {
  const live = useMemo(() => simulate('live'), []);
  const solo = useMemo(() => simulate('end'), []);
  return (
    <>
      <div className="page-head" style={{ marginTop: 28 }}>
        <h2>Email stream replay</h2>
        <span className="muted">
          {live.steps.length} emails from an empty inbox, {live.conversations} real conversations. Run it live from the mock mail server.
        </span>
      </div>
      <div className="tiles">
        <div className={`tile ${live.perfect ? 'ok' : 'bad'}`}>
          <div className="tile-label">Enquiries built</div>
          <div className="tile-value">
            {live.enquiries.length}/{live.conversations}
          </div>
          <div className="muted small">{live.perfect ? 'one per real conversation' : 'grouping is off'}</div>
        </div>
        <div className={`tile ${live.wrongAttach + solo.wrongAttach === 0 ? 'ok' : 'bad'}`}>
          <div className="tile-label">Wrong attachments</div>
          <div className="tile-value">{live.wrongAttach + solo.wrongAttach}</div>
          <div className="muted small">with and without a reviewer</div>
        </div>
        <div className={`tile ${live.duplicates === 0 ? 'ok' : 'bad'}`}>
          <div className="tile-label">Duplicate enquiries</div>
          <div className="tile-value">{live.duplicates}</div>
        </div>
        <div className="tile ok">
          <div className="tile-label">Review clicks</div>
          <div className="tile-value">
            {live.humanConfirms}/{live.reviewItems}
          </div>
          <div className="muted small">were simple confirmations</div>
        </div>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>#</th>
            <th>From</th>
            <th>Truth</th>
            <th>System</th>
            <th>Graded</th>
            <th>What it tests</th>
          </tr>
        </thead>
        <tbody>
          {live.steps.map((st) => (
            <tr key={st.item.id}>
              <td className="muted small">{st.item.id}</td>
              <td className="small">
                {st.item.dir === 'out' ? '→ ' : '← '}
                {st.item.from.email}
              </td>
              <td className="small">{TRUTH_LABEL[st.item.truth]}</td>
              <td className="small">{String(st.cls).replace('_', ' ')}</td>
              <td>
                <Badge tone={VERDICT_TONE[st.verdict]}>{st.verdict.replace('-', ' ')}</Badge>
              </td>
              <td className="small muted">{st.item.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="card" style={{ marginTop: 10 }}>
        <h4>Enquiries built</h4>
        {live.enquiries.map((e) => (
          <div key={e.id} className="small">
            <b>{e.title}</b> · {e.threads} threads · {e.emails} emails · <span className="muted">{e.truths.map((t) => TRUTH_LABEL[t]).join(' + ')}</span>
          </div>
        ))}
      </div>
    </>
  );
}
