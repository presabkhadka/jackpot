import { useId, type ReactElement } from 'react';

const OUTLINE = '#2b0a1a';

/**
 * Glossy fruit-machine artwork keyed by backend symbol id (viewBox 0 0 48 48).
 * `g(name)` scopes gradient ids so many symbols can share a page.
 */
const ART: Record<string, (g: (n: string) => string) => ReactElement> = {
  CHERRY: (g) => (
    <>
      <defs>
        <radialGradient id={g('c')} cx="35%" cy="30%" r="70%">
          <stop offset="0" stopColor="#ff9a9a" />
          <stop offset="0.35" stopColor="#ff2a2a" />
          <stop offset="1" stopColor="#8a0010" />
        </radialGradient>
        <linearGradient id={g('l')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8ef06a" />
          <stop offset="1" stopColor="#1f8a2a" />
        </linearGradient>
      </defs>
      <path d="M25 7C22 13 16 20 14.5 27" stroke={OUTLINE} strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M25 7C27 14 31 21 33.5 27" stroke={OUTLINE} strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M25 7C22 13 16 20 14.5 27" stroke="#3fa83a" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M25 7C27 14 31 21 33.5 27" stroke="#3fa83a" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M25 7C30 2 38 3 41 8C35 11 29 10 25 7Z" fill={`url(#${g('l')})`} stroke={OUTLINE} strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="14" cy="33" r="9" fill={`url(#${g('c')})`} stroke={OUTLINE} strokeWidth="1.8" />
      <circle cx="33.5" cy="33" r="9" fill={`url(#${g('c')})`} stroke={OUTLINE} strokeWidth="1.8" />
      <ellipse cx="10.8" cy="29.5" rx="2.6" ry="1.8" fill="#fff" opacity="0.85" />
      <ellipse cx="30.3" cy="29.5" rx="2.6" ry="1.8" fill="#fff" opacity="0.85" />
    </>
  ),
  APPLE: (g) => (
    <>
      <defs>
        <radialGradient id={g('a')} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ffb0a0" />
          <stop offset="0.35" stopColor="#ff3b30" />
          <stop offset="1" stopColor="#8a0a0a" />
        </radialGradient>
      </defs>
      <path d="M24 13C24 9 26 6 29 5" stroke={OUTLINE} strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d="M26 9C29 4 36 4 38 7C34 10 29 10 26 9Z" fill="#4fc23f" stroke={OUTLINE} strokeWidth="1.5" strokeLinejoin="round" />
      <path
        d="M24 14C17 11 8 15 8 26C8 36 15 43 20.5 43C22.5 43 23 42 24 42C25 42 25.5 43 27.5 43C33 43 40 36 40 26C40 15 31 11 24 14Z"
        fill={`url(#${g('a')})`}
        stroke={OUTLINE}
        strokeWidth="1.8"
      />
      <ellipse cx="15" cy="21" rx="3.5" ry="2.3" transform="rotate(-30 15 21)" fill="#fff" opacity="0.8" />
    </>
  ),
  LEMON: (g) => (
    <>
      <defs>
        <radialGradient id={g('y')} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#fffbd0" />
          <stop offset="0.4" stopColor="#ffe23a" />
          <stop offset="1" stopColor="#d18a00" />
        </radialGradient>
      </defs>
      <path
        d="M6 25C6 18 13 11 24 11C35 11 42 18 42 25C42 32 35 39 24 39C13 39 6 32 6 25Z"
        transform="rotate(-18 24 25)"
        fill={`url(#${g('y')})`}
        stroke={OUTLINE}
        strokeWidth="1.8"
      />
      <path d="M40 15L44 12" stroke={OUTLINE} strokeWidth="3" strokeLinecap="round" />
      <path d="M8 33L4.5 36" stroke={OUTLINE} strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="17" cy="20" rx="5" ry="2.4" transform="rotate(-25 17 20)" fill="#fff" opacity="0.8" />
    </>
  ),
  ORANGE: (g) => (
    <>
      <defs>
        <radialGradient id={g('o')} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ffe0a8" />
          <stop offset="0.35" stopColor="#ff9a1a" />
          <stop offset="1" stopColor="#b04a00" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="27" r="15" fill={`url(#${g('o')})`} stroke={OUTLINE} strokeWidth="1.8" />
      <path d="M24 12C25 9 28 7 32 7C31 11 28 13 24 12Z" fill="#4fc23f" stroke={OUTLINE} strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="24" cy="12.5" r="1.6" fill={OUTLINE} />
      <ellipse cx="17" cy="21" rx="4" ry="2.5" transform="rotate(-35 17 21)" fill="#fff" opacity="0.75" />
    </>
  ),
  WATERMELON: (g) => (
    <>
      <defs>
        <linearGradient id={g('r')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff7a8a" />
          <stop offset="1" stopColor="#e0102e" />
        </linearGradient>
      </defs>
      <path d="M4 18C4 31 13 41 24 41C35 41 44 31 44 18Z" fill="#1f8a2a" stroke={OUTLINE} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M7 18C7 29 14.5 37.5 24 37.5C33.5 37.5 41 29 41 18Z" fill="#d6ffb0" />
      <path d="M9.5 18C9.5 27.5 16 35 24 35C32 35 38.5 27.5 38.5 18Z" fill={`url(#${g('r')})`} />
      <path d="M4 18H44" stroke={OUTLINE} strokeWidth="1.8" strokeLinecap="round" />
      {[
        [17, 23],
        [24, 27],
        [31, 23],
        [20.5, 30],
        [27.5, 30],
      ].map(([x, y]) => (
        <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="1.3" ry="2" fill="#1a0a10" />
      ))}
      <path d="M12 20.5C14 22 17 22.5 19 22" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
    </>
  ),
  GRAPE: (g) => (
    <>
      <defs>
        <radialGradient id={g('p')} cx="35%" cy="30%" r="70%">
          <stop offset="0" stopColor="#b8c8ff" />
          <stop offset="0.4" stopColor="#4a5cff" />
          <stop offset="1" stopColor="#1a1680" />
        </radialGradient>
      </defs>
      <path d="M24 11V5" stroke={OUTLINE} strokeWidth="3" strokeLinecap="round" />
      <path d="M24 8C28 3 35 4 37 8C33 11 28 11 24 8Z" fill="#4fc23f" stroke={OUTLINE} strokeWidth="1.5" strokeLinejoin="round" />
      {[
        [17, 16],
        [24, 15],
        [31, 16],
        [13.5, 23],
        [20.5, 23],
        [27.5, 23],
        [34.5, 23],
        [17, 30],
        [24, 30],
        [31, 30],
        [20.5, 37],
        [27.5, 37],
        [24, 43],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="4.6" fill={`url(#${g('p')})`} stroke={OUTLINE} strokeWidth="1.2" />
          <circle cx={x! - 1.5} cy={y! - 1.6} r="1.2" fill="#fff" opacity="0.85" />
        </g>
      ))}
    </>
  ),
  BELL: (g) => (
    <>
      <defs>
        <linearGradient id={g('b')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c98a12" />
          <stop offset="0.3" stopColor="#fff2a8" />
          <stop offset="0.6" stopColor="#ffd23f" />
          <stop offset="1" stopColor="#b8740a" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="6.5" r="2.6" fill="#ffd23f" stroke={OUTLINE} strokeWidth="1.5" />
      <path
        d="M24 9C15.5 9 12 15.5 12 23.5V30L7.5 35.5H40.5L36 30V23.5C36 15.5 32.5 9 24 9Z"
        fill={`url(#${g('b')})`}
        stroke={OUTLINE}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M7.5 35.5H40.5" stroke={OUTLINE} strokeWidth="1.8" />
      <circle cx="24" cy="39.5" r="4" fill="#e8a317" stroke={OUTLINE} strokeWidth="1.5" />
      <path d="M17 17C17.5 14 19.5 12 22 11.5" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
    </>
  ),
  SEVEN: (g) => (
    <>
      <defs>
        <linearGradient id={g('s')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff36a" />
          <stop offset="0.45" stopColor="#ffb300" />
          <stop offset="1" stopColor="#ff5a00" />
        </linearGradient>
      </defs>
      <path
        d="M9 7H40V14L25.5 42H14.5L28 15H9Z"
        fill={`url(#${g('s')})`}
        stroke="#c4000f"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path d="M9 7H40V14L25.5 42H14.5L28 15H9Z" fill="none" stroke={OUTLINE} strokeWidth="1" strokeLinejoin="round" />
      <path d="M12 10H36" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity="0.8" />
    </>
  ),
};

export function FruitSymbol({ id, name, className = 'h-14 w-14' }: { id: string; name?: string; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const art = ART[id];
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" role="img" aria-label={name ?? id.toLowerCase()}>
      {art ? (
        art((n) => `${uid}-${n}`)
      ) : (
        // Unknown symbol from a future config: still render something legible.
        <text x="24" y="30" textAnchor="middle" fontSize="12" fontFamily="monospace" fill="#F0EFFE">
          {id.slice(0, 3)}
        </text>
      )}
    </svg>
  );
}

/** Cherry brand mark for the header. */
export function BrandMark({ className = 'h-6 w-6' }: { className?: string }) {
  return <FruitSymbol id="CHERRY" name="Fruit Machine" className={className} />;
}
