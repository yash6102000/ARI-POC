import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { initials } from '../lib/format';

export function Avatar({ name, color, size = 28, badge }: { name: string; color?: string; size?: number; badge?: ReactNode }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: color ?? '#d8d2cb', fontSize: size * 0.42 }}>
      {size >= 40 ? initials(name).slice(0, 1) : initials(name)}
      {badge && <span className="avatar-badge">{badge}</span>}
    </span>
  );
}

export const artistColor = (hue: number) => `hsl(${hue} 35% 42%)`;

export function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Toaster() {
  const [items, setItems] = useState<{ id: number; msg: string }[]>([]);
  useEffect(() => {
    const h = (e: Event) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { id, msg: (e as CustomEvent<string>).detail }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3800);
    };
    window.addEventListener('app-toast', h);
    return () => window.removeEventListener('app-toast', h);
  }, []);
  return (
    <div className="toaster">
      {items.map((i) => (
        <div key={i.id} className="toast">
          {i.msg}
        </div>
      ))}
    </div>
  );
}

export function ScoreBar({ value, tone }: { value: number; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <span className={`scorebar ${tone ?? ''}`}>
      <span style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
    </span>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'orange' | 'green' | 'red' | 'yellow' | 'blue' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
