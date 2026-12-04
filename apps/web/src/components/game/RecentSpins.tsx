import type { GameConfigurationDto, SpinDto } from '@jackpot/shared';
import { formatCredits, formatTime } from '@/lib/format';
import { FruitSymbol } from './Symbol';

interface Props {
  spins: SpinDto[] | undefined;
  config: GameConfigurationDto | undefined;
}

export function RecentSpins({ spins, config }: Props) {
  const names = Object.fromEntries(config?.symbols.map((s) => [s.id, s.name]) ?? []);
  const empty = spins && spins.length === 0;

  return (
    <div className="flex flex-col gap-gutter-sm lg:col-span-8">
      <div className="flex items-center justify-between">
        <h2 className="font-label text-label-sm uppercase text-primary">Recent Spins</h2>
        <span className="font-mono text-mono-sm text-on-surface-variant">LATEST 5 ROUNDS</span>
      </div>

      {/* Desktop / tablet: table */}
      <div className="hidden w-full overflow-x-auto panel rounded-2xl sm:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-outline-variant bg-surface-container-lowest">
              {['Symbols', 'Bet', 'Reward', 'Status'].map((h) => (
                <th key={h} scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-on-surface-variant">
                  {h}
                </th>
              ))}
              <th scope="col" className="px-4 py-3 text-right font-label text-label-sm uppercase text-on-surface-variant">
                Time
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {spins?.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    {s.reels.map((r, i) => (
                      <FruitSymbol key={i} id={r} name={names[r]} className="h-6 w-6" />
                    ))}
                  </div>
                </td>
                <td className="px-4 py-2.5 font-mono text-mono-sm tabular-nums text-on-surface-variant">{formatCredits(s.betAmount)} CR</td>
                <td className={`px-4 py-2.5 font-mono text-mono-sm tabular-nums ${s.isWinner ? 'font-bold text-primary' : 'text-on-surface-variant'}`}>
                  {s.isWinner ? `+${formatCredits(s.payoutAmount)}` : '0'} CR
                </td>
                <td className={`px-4 py-2.5 font-label text-label-sm ${s.isWinner ? 'text-success' : 'text-on-surface-variant'}`}>
                  {s.isWinner ? 'WIN' : 'MISS'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-mono-sm tabular-nums text-on-surface-variant">{formatTime(s.createdAt)}</td>
              </tr>
            ))}
            {empty && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center font-body text-body-md text-on-surface-variant">
                  No spins yet. Pull the lever!
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile: compact list */}
      <div className="flex flex-col divide-y divide-outline-variant panel rounded-2xl px-4 sm:hidden">
        {spins?.map((s) => (
          <div key={s.id} className="flex items-center justify-between py-2">
            <div className="flex items-center gap-1.5">
              {s.reels.map((r, i) => (
                <FruitSymbol key={i} id={r} name={names[r]} className="h-5 w-5" />
              ))}
            </div>
            <span className={`font-mono text-mono-sm tabular-nums ${s.isWinner ? 'font-bold text-success' : 'text-on-surface-variant'}`}>
              {s.isWinner ? `+${formatCredits(s.payoutAmount)}` : '0'} CR
            </span>
          </div>
        ))}
        {empty && <p className="py-4 text-center font-body text-body-md text-on-surface-variant">No spins yet.</p>}
      </div>
    </div>
  );
}
