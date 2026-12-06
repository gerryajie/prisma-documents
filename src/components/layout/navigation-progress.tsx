'use client';

import { useEffect, useRef } from 'react';

/**
 * Thin bar at the top while an in-app link navigation is in flight. The current page stays on screen until the next one
 * is ready (no full-page skeleton flashing in between), and the bar shows that the click was registered. It starts on a
 * same-origin link click and finishes when the URL changes (the new page has rendered), with a safety stop for links that
 * never change the URL (downloads, prevented clicks).
 */
export function NavigationProgress() {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let from = '';
    let active = false;
    let frame = 0;
    let safety: ReturnType<typeof setTimeout> | undefined;
    let grow: Animation | undefined;

    const finish = () => {
      if (!active) return;
      active = false;
      cancelAnimationFrame(frame);
      clearTimeout(safety);
      const el = bar.current;
      if (!el) return;
      grow?.cancel();
      el.animate([{ transform: 'scaleX(1)', opacity: 1 }, { transform: 'scaleX(1)', opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
    };
    const watch = () => { if (location.href !== from) finish(); else frame = requestAnimationFrame(watch); };

    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page or only a #hash
      const el = bar.current;
      if (!el) return;
      from = location.href;
      active = true;
      cancelAnimationFrame(frame);
      clearTimeout(safety);
      grow?.cancel();
      // Hidden for the first 120 ms, so quick navigations do not flash a bar either.
      grow = el.animate([{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(0.15)', opacity: 1, offset: 0.05 }, { transform: 'scaleX(0.85)', opacity: 1 }],
        { duration: 8000, delay: 120, easing: 'cubic-bezier(0.1, 0.7, 0.2, 1)', fill: 'both' });
      frame = requestAnimationFrame(watch);
      safety = setTimeout(finish, 10000);
    };

    document.addEventListener('click', onClick, true); // capture: runs before Next's <Link> handles the click
    window.addEventListener('popstate', finish);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', finish);
      cancelAnimationFrame(frame);
      clearTimeout(safety);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5">
      <div ref={bar} className="h-full origin-left bg-gradient-to-r from-cyan-400 via-primary to-ember-500 opacity-0" style={{ transform: 'scaleX(0)' }} />
    </div>
  );
}
