/**
 * Lets non-React code (the Edge Function client) tell the AuthProvider that the server has
 * rejected the current session, so the app signs out instead of retrying with a dead token.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function onSessionRejected(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function reportSessionRejected() {
  for (const fn of listeners) fn();
}
