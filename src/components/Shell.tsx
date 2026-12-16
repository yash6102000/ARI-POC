import { useEffect, useRef, useState } from 'react';
import { llmStatus } from '../lib/llm';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Archive, CircleHelp, FlaskConical, GitMerge, Heart, Mail, Megaphone, MessageSquare, Send, Server, Settings, Sparkles, XCircle,
} from 'lucide-react';
import { useAppState } from '../store';
import { toast } from '../lib/toast';
import { CLS_LABEL } from './LinkInspector';
import { Toaster } from './ui';

const TOP = [['Home'], ['Leads', true], ['Projects'], null, ['Artists'], ['Clients'], null, ['Finance'], ['Legal'], ['Analytics']] as const;

export function Shell() {
  const s = useAppState();
  const pending = s.links.filter((l) => l.status === 'pending').length;

  // Announce mail that arrives from the mock mail server (often in another tab).
  const seen = useRef(s.emails.length);
  useEffect(() => {
    if (s.emails.length > seen.current) {
      for (const e of s.emails.slice(seen.current)) {
        if (e.direction !== 'inbound') continue;
        const link = s.links.find((l) => l.emailId === e.id);
        toast(`New email from ${e.from.name}${link ? ` · ${CLS_LABEL[link.cls]}` : ''}`);
      }
    }
    seen.current = s.emails.length;
  }, [s.emails, s.links]);

  const side = [
    { to: '/leads/enquiries', icon: MessageSquare, label: 'Enquiries' },
    { to: '/leads/review', icon: GitMerge, label: 'Review', count: pending },
    { to: '/leads/outbox', icon: Send, label: 'Outbox' },
    { to: '/leads/outreach', icon: Megaphone, label: 'Outreach', disabled: true },
    { to: '/leads/rejected', icon: XCircle, label: 'Rejected' },
    { to: '/leads/archive', icon: Archive, label: 'Archive' },
    { to: '/leads/all-emails', icon: Mail, label: 'All Emails' },
    { to: '/leads/fans', icon: Heart, label: 'Fans', disabled: true },
    { to: '/leads/settings', icon: Settings, label: 'Settings' },
  ];

  return (
    <div className="app">
      <header className="topnav">
        <Link to="/" className="logo" aria-label="Home">
          <svg width="20" height="18" viewBox="0 0 20 18">
            <path d="M10 0 20 18h-5.2L10 9.2 5.2 18H0z" fill="#1d1d1d" />
          </svg>
        </Link>
        <nav className="topnav-links">
          {TOP.map((t, i) =>
            t === null ? (
              <span key={i} className="sep" />
            ) : (
              <span key={i} className={t[1] ? 'active' : ''}>
                {t[0]}
              </span>
            ),
          )}
        </nav>
        <div className="topnav-right">
          <a className="pill" href="/mail" target="_blank" rel="noreferrer">
            <Server size={13} /> Mock mail server
          </a>
          <GeminiPill />
          <NavLink className="pill" to="/evals">
            <FlaskConical size={13} /> Evals
          </NavLink>
          <Sparkles size={17} color="#f26b3a" fill="#f26b3a" />
          <CircleHelp size={17} />
          <Settings size={17} />
          <span className="me-avatar">AO</span>
        </div>
      </header>
      <div className="frame">
        <aside className="sidebar">
          {side.map((i) =>
            i.disabled ? (
              <span key={i.to} className="side-item disabled" title="Out of scope for this prototype">
                <i.icon size={16} /> {i.label}
              </span>
            ) : (
              <NavLink key={i.to} to={i.to} className={({ isActive }) => `side-item ${isActive ? 'active' : ''}`}>
                <i.icon size={16} /> {i.label}
                {!!i.count && <span className="count">{i.count}</span>}
              </NavLink>
            ),
          )}
        </aside>
        <main className="content">
          <Outlet />
        </main>
      </div>
      <Toaster />
    </div>
  );
}

function GeminiPill() {
  const [st, setSt] = useState<{ enabled: boolean; model: string; providers?: string[] } | null>(null);
  useEffect(() => {
    void llmStatus().then(setSt);
  }, []);
  if (!st) return null;
  return (
    <span className={`pill ${st.enabled ? 'on' : ''}`} title={st.enabled ? 'Summaries, drafts and second opinions are written by Gemini' : 'Set GEMINI_API_KEY in .env.local'}>
      <Sparkles size={13} /> {st.enabled ? `${(st.providers ?? ['gemini']).map((p) => (p === 'grok' ? 'Grok' : 'Gemini')).join(' → ')} · ${st.model}` : 'AI off'}
    </span>
  );
}
