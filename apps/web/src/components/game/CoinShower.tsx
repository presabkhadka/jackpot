/** Decorative gold-coin rain for big wins. Positions derive from the index so rendering stays pure. */
export function CoinShower({ count = 36 }: { count?: number }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const r = (n: number) => ((i * 9301 + n * 49297) % 233280) / 233280;
        const size = 18 + Math.round(r(1) * 18);
        return (
          <span
            key={i}
            className="coin"
            style={{
              left: `${r(2) * 100}%`,
              width: size,
              height: size,
              animationDuration: `${1.6 + r(3) * 1.6}s`,
              animationDelay: `${r(4) * 0.9}s`,
            }}
          />
        );
      })}
    </div>
  );
}
