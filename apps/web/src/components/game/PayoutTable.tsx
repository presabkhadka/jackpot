import type { GameConfigurationDto } from '@jackpot/shared';
import { FruitSymbol } from './Symbol';

interface Props {
  config: GameConfigurationDto | undefined;
  activeRuleId: string | null;
}

/** Paytable rendered from the server config (never hardcoded), in the order set in the admin panel. */
export function PayoutTable({ config, activeRuleId }: Props) {
  const names = Object.fromEntries(config?.symbols.map((s) => [s.id, s.name]) ?? []);
  const rules = config?.paytable ?? [];

  return (
    <article className="flex w-full flex-col gap-gutter-md panel rounded-2xl p-4 sm:p-5">
      <header className="flex items-center justify-between border-b border-outline-variant pb-3">
        <h2 className="font-label text-label-sm uppercase text-primary">Payout Table</h2>
        <span className="font-mono text-mono-sm text-on-surface-variant">× BET</span>
      </header>

      {!config ? (
        <ul className="flex flex-col gap-gutter-sm" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="h-11 animate-pulse rounded border border-outline-variant bg-surface-container-lowest" />
          ))}
        </ul>
      ) : (
        <ul className="grid grid-cols-1 gap-gutter-sm sm:grid-cols-2 lg:grid-cols-1">
          {rules.map((rule) => {
            const active = rule.id === activeRuleId;
            return (
              <li
                key={rule.id}
                className={`flex items-center justify-between gap-3 rounded border px-3 py-2 transition-colors duration-150 ${
                  active ? 'border-primary bg-primary/20 shadow-[0_0_18px_rgba(255,210,63,0.55)]' : 'panel-row'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex shrink-0 items-center gap-0.5" aria-hidden="true">
                    {rule.pattern.map((p, i) =>
                      p === 'ANY' ? (
                        <span key={i} className="flex h-6 w-6 items-center justify-center font-mono text-mono-sm text-outline">
                          ·
                        </span>
                      ) : (
                        <FruitSymbol key={i} id={p} name={names[p]} className="h-6 w-6" />
                      ),
                    )}
                  </div>
                  <span className="truncate font-body text-body-md text-on-surface">{rule.name}</span>
                </div>
                <span className="font-mono text-mono-md tabular-nums text-primary">{rule.multiplier}x</span>
              </li>
            );
          })}
        </ul>
      )}

      <footer className="border-t border-outline-variant pt-3">
        <p className="font-body text-body-md text-on-surface-variant">
          Virtual credits only. Multipliers apply to your active bet on the center winning line; only the highest
          win pays.
          {config && (
            <span className="mt-1 block font-mono text-mono-sm">
              Return to player {(config.rtpBasisPoints / 100).toFixed(2)}% · v{config.version}
            </span>
          )}
        </p>
      </footer>
    </article>
  );
}
