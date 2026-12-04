import type { PlayerStatsDto } from '@jackpot/shared';
import { formatCredits } from '@/lib/format';

export function PlayerStats({ stats }: { stats: PlayerStatsDto | undefined }) {
  const tiles: Array<{ label: string; value: string; tone: string }> = [
    { label: 'Total Spins', value: stats ? formatCredits(stats.totalSpins) : '–', tone: 'text-on-surface' },
    { label: 'Total Wins', value: stats ? formatCredits(stats.totalWins) : '–', tone: 'text-success' },
    { label: 'Credits Won', value: stats ? formatCredits(stats.totalRewards) : '–', tone: 'text-on-surface' },
    { label: 'Biggest Win', value: stats ? formatCredits(stats.biggestWin) : '–', tone: 'text-primary' },
  ];
  return (
    <article className="flex flex-col gap-gutter-md panel rounded-2xl p-4 sm:p-5 lg:col-span-4">
      <header className="flex items-center justify-between border-b border-outline-variant pb-3">
        <h2 className="font-label text-label-sm uppercase text-primary">Player Statistics</h2>
        <span className="font-mono text-mono-sm text-on-surface-variant">ALL TIME</span>
      </header>
      <dl className="grid grid-cols-2 gap-gutter-md">
        {tiles.map((t) => (
          <div key={t.label} className="panel-row rounded-xl p-3">
            <dt className="font-body text-body-md text-on-surface-variant">{t.label}</dt>
            <dd className={`font-mono text-mono-lg tabular-nums ${t.tone}`}>{t.value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}
