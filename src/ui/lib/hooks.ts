import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function usePrefersReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/** Width of an element, updated on resize. */
export function useElementWidth<T extends HTMLElement>(fallback = 600): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Animate a numeric pair (an axis domain) toward a target. Geometry is
 * recomputed from the interpolated domain each frame, so bars stay attached
 * to their baseline while the axis moves. Disabled under reduced motion.
 */
export function useAnimatedPair(target: [number, number], log: boolean, reduced: boolean, duration = 320): [number, number] {
  const [value, setValue] = useState<[number, number]>(target);
  const currentRef = useRef<[number, number]>(target);
  useEffect(() => {
    const from = currentRef.current;
    if (from[0] === target[0] && from[1] === target[1]) return;
    const toSpace = (v: number) => (log ? Math.log(v) : v);
    const fromSpace = (v: number) => (log ? Math.exp(v) : v);
    const canInterpolate = !reduced && (!log || (from[0] > 0 && from[1] > 0));
    let raf = 0;
    if (!canInterpolate) {
      raf = requestAnimationFrame(() => {
        currentRef.current = target;
        setValue(target);
      });
      return () => cancelAnimationFrame(raf);
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const e = easeOutCubic(t);
      const next: [number, number] = [
        fromSpace(toSpace(from[0]) + (toSpace(target[0]) - toSpace(from[0])) * e),
        fromSpace(toSpace(from[1]) + (toSpace(target[1]) - toSpace(from[1])) * e),
      ];
      currentRef.current = t >= 1 ? target : next;
      setValue(currentRef.current);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target[0], target[1], log, reduced, duration]);
  // Under reduced motion the target is shown at once.
  return reduced ? target : value;
}
