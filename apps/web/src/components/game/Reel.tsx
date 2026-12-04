'use client';

import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { FruitSymbol } from './Symbol';
import {
  REEL_OVERSHOOT,
  REEL_SPEED,
  REEL_STOP_MS,
  slowdown,
  slowdownSpeed,
  planStop,
} from '@/lib/spin-machine';

interface ReelProps {
  index: number;
  order: string[];
  names: Record<string, string>;
  /** The symbol on the win line once the reel has stopped (the server's result). */
  symbol: string;
  spinning: boolean;
  /** Slow down onto `symbol` (a live spin). False places it at rest at once (page load, refresh). */
  animateStop: boolean;
  /** This reel is part of the winning prize. */
  highlight: boolean;
}

// The window is two cells tall: one full symbol on the win line, with half of
// each neighbour above and below. --cell (globals.css) matches the cell height.
const DRUM = 'drum relative h-48 overflow-hidden sm:h-64';
const CELL = 'flex h-24 shrink-0 items-center justify-center sm:h-32';
const ICON =
  'h-16 w-16 drop-shadow-[0_4px_3px_rgba(80,30,0,0.45)] sm:h-24 sm:w-24';

/** Lever-pull kick: the reel nudges back this fast for this long before spinning up. */
const KICK_SPEED = -1.6;
const KICK_S = 0.1;
/** Time to reach full speed. */
const SPIN_UP_S = 0.35;
const SLOWDOWN_SHARE = 0.84; // of REEL_STOP_MS; the rest settles back from the overshoot

/**
 * One reel: a golden drum. It is a single strip with one position that only
 * ever moves forward, so it starts from the symbols it stopped on, spins up,
 * and slows down onto the result without ever swapping what is shown.
 * The position is drawn straight to the DOM each frame (no React renders).
 */
export const Reel = memo(function Reel({
  index,
  order,
  names,
  symbol,
  spinning,
  animateStop,
  highlight,
}: ReelProps) {
  const cycle = order.length ? order : [symbol];
  const n = cycle.length;
  const target = Math.max(0, cycle.indexOf(symbol));
  // Three copies, so the symbols above and below the line always exist.
  const strip = [...cycle, ...cycle, ...cycle];

  const stripRef = useRef<HTMLDivElement>(null);
  const motion = useRef({ pos: target, speed: 0, frame: 0 });
  const cellPx = useRef(0);

  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const m = motion.current;
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    // Only a transform changes per frame (compositor-only: no style recalc,
    // no repaint); the blur is a class that flips once each way per spin.
    if (!cellPx.current)
      cellPx.current =
        (el.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
    const onResize = () => {
      cellPx.current =
        (el.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
      draw();
    };
    window.addEventListener('resize', onResize);
    let blurred = el.classList.contains('reel-blur');
    const draw = () => {
      const pos = ((m.pos % n) + n) % n;
      el.style.transform = `translate3d(0, ${(cellPx.current * (0.5 - n - pos)).toFixed(2)}px, 0)`;
      const blur = !reduced && m.speed > 8;
      if (blur !== blurred) {
        el.classList.toggle('reel-blur', blur);
        blurred = blur;
      }
    };
    cancelAnimationFrame(m.frame);

    if (spinning) {
      const top = reduced ? 4 : REEL_SPEED;
      // Times come from the frame timestamps only: they can be a little earlier
      // than performance.now() here, which would run the reel backwards.
      let begin = -1;
      let last = 0;
      const tick = (now: number) => {
        if (begin < 0) begin = last = now;
        const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
        last = now;
        const t = (now - begin) / 1000;
        if (!reduced && t < KICK_S) m.speed = KICK_SPEED;
        else
          m.speed = Math.min(
            top,
            Math.max(m.speed, 0) + (top * dt) / SPIN_UP_S,
          );
        m.pos += m.speed * dt;
        draw();
        m.frame = requestAnimationFrame(tick);
      };
      m.frame = requestAnimationFrame(tick);
    } else if (animateStop && m.speed > 0) {
      const total = REEL_STOP_MS / 1000;
      const slow = total * SLOWDOWN_SHARE;
      // Fixed-length stop: re-phase the strip by whole cells (invisible at full
      // speed) so the result lands after the same distance every time.
      const { from, distance } = planStop(m.pos, target, n);
      m.pos = from;
      draw();
      const vT = m.speed * slow;
      let begin = -1;
      const tick = (now: number) => {
        if (begin < 0) begin = now;
        const t = Math.max(0, now - begin) / 1000;
        if (t < slow) {
          const u = t / slow;
          m.pos = from + slowdown(u, vT, distance + REEL_OVERSHOOT);
          m.speed = slowdownSpeed(u, vT, distance + REEL_OVERSHOOT) / slow;
        } else if (t < total) {
          // Settle back from the overshoot (ease in-out).
          const u = (t - slow) / (total - slow);
          m.pos = from + distance + REEL_OVERSHOOT * (1 - u * u * (3 - 2 * u));
          m.speed = 0;
        } else {
          m.pos = target;
          m.speed = 0;
          draw();
          return;
        }
        draw();
        m.frame = requestAnimationFrame(tick);
      };
      m.frame = requestAnimationFrame(tick);
    } else {
      m.pos = target;
      m.speed = 0;
      draw();
    }
    return () => {
      cancelAnimationFrame(m.frame);
      window.removeEventListener('resize', onResize);
    };
  }, [spinning, animateStop, target, n]);

  const center = n + target;
  const pulse = highlight && !spinning;
  // The strip's symbols only change when the result or the win changes, never per frame.
  const cells = useMemo(
    () =>
      strip.map((id, j) => (
        <div key={j} className={CELL}>
          <div className={j === center && pulse ? 'win-pulse' : undefined}>
            <FruitSymbol id={id} name={names[id]} className={ICON} />
          </div>
        </div>
      )),
    // strip is derived from cycle
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cycle, names, center, pulse],
  );
  return (
    <div
      className={DRUM}
      role={spinning ? undefined : 'img'}
      aria-hidden={spinning ? true : undefined}
      aria-label={
        spinning ? undefined : `Reel ${index + 1}: ${names[symbol] ?? symbol}`
      }
    >
      {highlight && !spinning && (
        <div
          className="drum-win pointer-events-none absolute inset-0"
          aria-hidden="true"
        />
      )}
      <div
        ref={stripRef}
        className="reel-strip"
        style={{ '--reel-n': n, '--reel-pos': target } as React.CSSProperties}
      >
        {cells}
      </div>
      <div
        className="drum-shade pointer-events-none absolute inset-0"
        aria-hidden="true"
      />
      <div
        className="drum-gloss pointer-events-none absolute inset-0"
        aria-hidden="true"
      />
    </div>
  );
});
