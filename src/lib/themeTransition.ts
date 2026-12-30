import { flushSync } from 'react-dom';

export function toggleThemeWithTransition(
  event: { currentTarget?: HTMLElement | null; clientX?: number; clientY?: number } | null,
  applyTheme: () => void
) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void> };
  };

  if (prefersReduced || typeof doc.startViewTransition !== 'function') {
    // Graceful 280ms cross-fade fallback transition
    document.documentElement.classList.add('theme-fallback-transition');
    applyTheme();
    window.setTimeout(() => {
      document.documentElement.classList.remove('theme-fallback-transition');
    }, 300);
    return;
  }

  let x = window.innerWidth / 2;
  let y = 32;
  if (event?.currentTarget) {
    const rect = event.currentTarget.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  } else if (typeof event?.clientX === 'number' && typeof event?.clientY === 'number') {
    x = event.clientX;
    y = event.clientY;
  }

  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        applyTheme();
      });
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 360,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {
        // ignore interrupted transitions
      });
  } catch {
    // Fallback if iframe or browser blocks startViewTransition
    document.documentElement.classList.add('theme-fallback-transition');
    applyTheme();
    window.setTimeout(() => {
      document.documentElement.classList.remove('theme-fallback-transition');
    }, 300);
  }
}
