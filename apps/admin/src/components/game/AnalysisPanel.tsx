'use client';

import { AlertTriangle, Loader2 } from 'lucide-react';
import type { GameAnalysisResult } from '@jackpot/shared';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { pct } from '@/lib/api';
import { cn } from '@/lib/utils';

export const RTP_LIMIT = 0.99;

export function Metric({ label, value, delta, tone }: { label: string; value: string; delta?: string; tone?: 'bad' | 'good' }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('text-lg font-semibold tabular-nums', tone === 'bad' && 'text-destructive')}>{value}</p>
      {delta && <p className="text-xs tabular-nums text-muted-foreground">{delta}</p>}
    </div>
  );
}

export function AnalysisPanel({ result, liveRtp, loading }: { result: GameAnalysisResult | undefined; liveRtp: number | undefined; loading: boolean }) {
  if (!result) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Analyzing…
      </div>
    );
  }
  if (!result.valid) {
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>This config can&apos;t be published</AlertTitle>
        <AlertDescription>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {result.issues.map((i, n) => (
              <li key={n}>
                {i.path && <span className="font-mono text-xs">{i.path}: </span>}
                {i.message}
              </li>
            ))}
          </ul>
        </AlertDescription>
      </Alert>
    );
  }

  const a = result.analysis;
  const diff = liveRtp === undefined ? undefined : a.rtp - liveRtp;
  return (
    <div className={cn('flex flex-col gap-4 transition-opacity', loading && 'opacity-60')}>
      <div className="grid grid-cols-2 gap-2">
        <Metric
          label="Return to player"
          value={pct(a.rtp)}
          tone={a.rtp >= RTP_LIMIT ? 'bad' : undefined}
          delta={diff === undefined || Math.abs(diff) < 1e-9 ? 'same as live' : `${diff > 0 ? '+' : ''}${(diff * 100).toFixed(2)} pts vs live`}
        />
        <Metric label="House edge" value={pct(a.houseEdge)} />
        <Metric label="Hit frequency" value={pct(a.hitFrequency)} delta={a.hitFrequency > 0 ? `1 in ${(1 / a.hitFrequency).toFixed(1)} spins` : undefined} />
        <Metric label="Volatility (std dev)" value={a.stdDev.toFixed(2)} delta={`max ${a.maxMultiplier}× · ${BigInt(a.totalCombinations).toLocaleString('en-US')} combos`} />
      </div>
      {a.rtp >= RTP_LIMIT && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>RTP too high</AlertTitle>
          <AlertDescription>Publishing is blocked at {pct(RTP_LIMIT, 0)} RTP or more: the machine would pay out more than it takes in.</AlertDescription>
        </Alert>
      )}
      {/* The API also warns about the RTP limit; the alert above already says it. */}
      {a.warnings.filter((w) => !(a.rtp >= RTP_LIMIT && w.includes('limit'))).map((w) => (
        <Alert key={w}>
          <AlertTriangle />
          <AlertDescription>{w}</AlertDescription>
        </Alert>
      ))}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Prize</TableHead>
            <TableHead className="text-right">Odds</TableHead>
            <TableHead className="text-right">RTP share</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {a.rules.map((r) => (
            <TableRow key={r.ruleId}>
              <TableCell>
                {r.name} <span className="text-xs text-muted-foreground">{r.multiplier}×</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{r.probability > 0 ? `1 in ${Math.round(r.oneIn).toLocaleString('en-US')}` : 'never'}</TableCell>
              <TableCell className="text-right tabular-nums">{pct(r.rtpContribution)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">Exact figures from every reel combination, not a simulation. A prize only counts when it is the highest match.</p>
    </div>
  );
}
