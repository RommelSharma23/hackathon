'use client';

import { useEffect, useRef, useState } from 'react';
import { LogoMark } from './logo-mark';

const SHOW_AFTER_MS = 150; // quick navigations never flash the overlay
const MIN_VISIBLE_MS = 400; // once shown, it stays long enough not to flicker

/** True for the requests that mean "the page is changing": a navigation or a server action, not a background prefetch. */
function isPageRequest(init: RequestInit | undefined, input: RequestInfo | URL): boolean {
  const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (h.has('Next-Router-Prefetch')) return false;
  return h.has('Next-Action') || h.get('RSC') === '1';
}

/**
 * Shown on top of the screen the person is already looking at, while a page loads or a form is being processed.
 * It follows the app's own requests (page navigations and server actions) rather than replacing the page.
 */
export function LoadingOverlay() {
  const [visible, setVisible] = useState(false);
  const inflight = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shownAt = useRef(0);

  useEffect(() => {
    const original = window.fetch;
    const show = () => {
      if (visible || timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        if (inflight.current > 0) {
          shownAt.current = Date.now();
          setVisible(true);
        }
      }, SHOW_AFTER_MS);
    };
    const settle = () => {
      if (inflight.current > 0) return;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = undefined;
      }
      const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt.current));
      setTimeout(() => {
        if (inflight.current === 0) setVisible(false);
      }, wait);
    };

    window.fetch = function patched(input: RequestInfo | URL, init?: RequestInit) {
      if (!isPageRequest(init, input)) return original.call(window, input, init);
      inflight.current += 1;
      show();
      return original.call(window, input, init).finally(() => {
        inflight.current -= 1;
        settle();
      });
    } as typeof window.fetch;

    return () => {
      window.fetch = original;
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible) return null;
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <LogoMark />
      <p>Loading MailPilot</p>
    </div>
  );
}
