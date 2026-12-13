/**
 * Theme switch with a circular reveal that grows from the toggle button (View Transitions API).
 * Browsers without it, and people who prefer reduced motion, get an instant switch.
 */
type ViewTransitionDoc = Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };

export function switchTheme(dark: boolean, from?: HTMLElement | null) {
  const root = document.documentElement;
  const apply = () => {
    root.classList.toggle('dark', dark);
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* storage unavailable */ }
  };
  const doc = document as ViewTransitionDoc;
  if (!doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { apply(); return; }
  const r = from?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : innerWidth - 48;
  const y = r ? r.top + r.height / 2 : 32;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.themeSwitch = '';
  const transition = doc.startViewTransition(apply);
  transition.ready.then(() => {
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 700, easing: 'cubic-bezier(.22,.9,.24,1)', pseudoElement: '::view-transition-new(root)' },
    );
  }).catch(() => {});
  transition.finished.finally(() => { delete root.dataset.themeSwitch; });
}
