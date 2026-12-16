import { useSyncExternalStore } from 'react';
import type { State } from './types';
import { seed } from './data/seed';

/**
 * localStorage-backed store. The mock mail server (/mail) and the platform
 * share it, and stay in sync across browser tabs through the `storage` event.
 */
// Bump when the seed changes so existing browsers pick up the new demo data.
const KEY = 'enquiry-desk:v6';

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {
    /* fall through to seed */
  }
  const s = seed();
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}

let state = load();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const getState = () => state;

export function update<T = void>(fn: (draft: State) => T): T {
  const next = structuredClone(state);
  const out = fn(next);
  state = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  emit();
  return out;
}

/** Replace the whole state (used by the email-stream replay). */
export function replaceState(next: State) {
  state = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  emit();
}

export function resetState() {
  state = seed();
  localStorage.setItem(KEY, JSON.stringify(state));
  emit();
}

window.addEventListener('storage', (e) => {
  if (e.key === KEY && e.newValue) {
    state = JSON.parse(e.newValue) as State;
    emit();
  }
});

export function useAppState() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    () => state,
  );
}
