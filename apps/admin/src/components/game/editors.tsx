'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import type { GameConfig } from '@/lib/api';

export type Edit = (recipe: (draft: GameConfig) => void) => void;

const TIERS = ['SMALL', 'MEDIUM', 'BIG', 'JACKPOT'] as const;
const MAX_SYMBOLS = 16;
const intOr = (v: string, fallback: number) => (v.trim() === '' || !Number.isFinite(Number(v)) ? fallback : Math.max(0, Math.trunc(Number(v))));

// ---------- Symbols ----------

export function SymbolsEditor({ config, edit }: { config: GameConfig; edit: Edit }) {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const used = new Set(config.paytable.flatMap((r) => r.pattern));
  const newId = id.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const idError = !newId
    ? null
    : !/^[A-Z][A-Z0-9_]*$/.test(newId) || newId === 'ANY'
      ? 'Start with a letter; letters, digits and _ only.'
      : config.symbols.some((s) => s.id === newId)
        ? 'That id already exists.'
        : null;

  function add() {
    if (!newId || idError) return;
    edit((d) => {
      d.symbols.push({ id: newId, name: name.trim() || newId });
      for (const reel of d.reels) reel.weights[newId] = 0;
    });
    setId('');
    setName('');
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        The symbols on the reels. A new symbol starts with weight 0 on every reel, so it never lands until you give it odds. Symbols without artwork show as text in the
        game.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-40">Id</TableHead>
            <TableHead>Display name</TableHead>
            <TableHead className="w-28">Used in paytable</TableHead>
            <TableHead className="w-12" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {config.symbols.map((s, i) => (
            <TableRow key={s.id}>
              <TableCell className="font-mono text-xs">{s.id}</TableCell>
              <TableCell>
                <Input value={s.name} aria-label={`${s.id} name`} onChange={(e) => edit((d) => void (d.symbols[i]!.name = e.target.value))} />
              </TableCell>
              <TableCell>{used.has(s.id) ? <Badge variant="secondary">Yes</Badge> : <span className="text-muted-foreground">No</span>}</TableCell>
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={used.has(s.id) || config.symbols.length <= 2}
                  title={used.has(s.id) ? 'Remove the paytable rules that use it first' : undefined}
                  aria-label={`Remove ${s.id}`}
                  onClick={() =>
                    edit((d) => {
                      d.symbols.splice(i, 1);
                      for (const reel of d.reels) delete reel.weights[s.id];
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="new-symbol-id">New symbol id</Label>
          <Input id="new-symbol-id" className="w-40 font-mono" placeholder="STAR" value={id} onChange={(e) => setId(e.target.value)} aria-invalid={!!idError} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="new-symbol-name">Name</Label>
          <Input id="new-symbol-name" className="w-48" placeholder="Star" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <Button variant="outline" onClick={add} disabled={!newId || !!idError || config.symbols.length >= MAX_SYMBOLS}>
          <Plus /> Add symbol
        </Button>
      </div>
      {idError && <p className="text-xs text-destructive">{idError}</p>}
      {config.symbols.length >= MAX_SYMBOLS && <p className="text-xs text-muted-foreground">The game supports at most {MAX_SYMBOLS} symbols.</p>}
    </div>
  );
}

// ---------- Reel odds ----------

export function ReelOddsEditor({ config, edit }: { config: GameConfig; edit: Edit }) {
  const totals = config.reels.map((r) => Object.values(r.weights).reduce((a, b) => a + b, 0));
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Integer weights per reel. A symbol&apos;s chance on a reel is its weight divided by that reel&apos;s total. Raising a weight makes that symbol land more often.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Symbol</TableHead>
            {config.reels.map((_, r) => (
              <TableHead key={r}>Reel {r + 1}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {config.symbols.map((s) => (
            <TableRow key={s.id}>
              <TableCell>
                <div className="font-medium">{s.name}</div>
                <div className="font-mono text-xs text-muted-foreground">{s.id}</div>
              </TableCell>
              {config.reels.map((reel, r) => {
                const w = reel.weights[s.id] ?? 0;
                return (
                  <TableCell key={r}>
                    <div className="flex items-center gap-2">
                      <Input
                        className="w-20 tabular-nums"
                        inputMode="numeric"
                        aria-label={`${s.name} weight on reel ${r + 1}`}
                        value={w}
                        onChange={(e) => edit((d) => void (d.reels[r]!.weights[s.id] = intOr(e.target.value, 0)))}
                      />
                      <span className="w-14 text-right text-xs tabular-nums text-muted-foreground">{totals[r] ? `${((w / totals[r]!) * 100).toFixed(1)}%` : '–'}</span>
                    </div>
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
          <TableRow>
            <TableCell className="text-muted-foreground">Total</TableCell>
            {totals.map((t, r) => (
              <TableCell key={r} className="tabular-nums text-muted-foreground">
                {t}
              </TableCell>
            ))}
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

// ---------- Paytable ----------

const slugId = (name: string, taken: Set<string>) => {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rule';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
};

export function PaytableEditor({ config, edit }: { config: GameConfig; edit: Edit }) {
  const options = [{ id: 'ANY', name: 'Any symbol' }, ...config.symbols];
  const move = (i: number, dir: -1 | 1) =>
    edit((d) => {
      const [rule] = d.paytable.splice(i, 1);
      d.paytable.splice(i + dir, 0, rule!);
    });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Prizes, in the order players see them on the payout table. When a spin matches several rules, only the highest multiplier pays. Multipliers are paid on the bet
        (5× on a 10 credit bet pays 50).
      </p>
      <div className="flex flex-col gap-2">
        {config.paytable.map((rule, i) => (
          <div key={rule.id} className="grid gap-3 rounded-lg border p-3 md:grid-cols-[auto_1fr_auto]">
            <div className="flex items-center gap-1 md:flex-col">
              <Button variant="ghost" size="icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${rule.name} up`}>
                <ArrowUp />
              </Button>
              <span className="w-6 text-center text-xs tabular-nums text-muted-foreground">{i + 1}</span>
              <Button variant="ghost" size="icon" disabled={i === config.paytable.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${rule.name} down`}>
                <ArrowDown />
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(9rem,1.5fr)_repeat(3,minmax(0,1fr))_5rem_minmax(6.5rem,0.8fr)]">
              <div className="grid gap-1.5">
                <Label className="text-xs" htmlFor={`rule-${i}-name`}>
                  Name
                </Label>
                <Input id={`rule-${i}-name`} value={rule.name} onChange={(e) => edit((d) => void (d.paytable[i]!.name = e.target.value))} />
              </div>
              {rule.pattern.map((p, r) => (
                <div key={r} className="grid gap-1.5">
                  <Label className="text-xs" htmlFor={`rule-${i}-reel-${r}`}>
                    Reel {r + 1}
                  </Label>
                  <Select value={p} onValueChange={(v) => edit((d) => void (d.paytable[i]!.pattern[r] = v))}>
                    <SelectTrigger id={`rule-${i}-reel-${r}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((o) => (
                        <SelectItem key={o.id} value={o.id}>
                          {o.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
              <div className="grid gap-1.5">
                <Label className="text-xs" htmlFor={`rule-${i}-multiplier`}>
                  Multiplier
                </Label>
                <Input
                  id={`rule-${i}-multiplier`}
                  inputMode="numeric"
                  className="tabular-nums"
                  value={rule.multiplier}
                  onChange={(e) => edit((d) => void (d.paytable[i]!.multiplier = intOr(e.target.value, 1) || 1))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs" htmlFor={`rule-${i}-tier`}>
                  Tier
                </Label>
                <Select value={rule.tier} onValueChange={(v) => edit((d) => void (d.paytable[i]!.tier = v as (typeof TIERS)[number]))}>
                  <SelectTrigger id={`rule-${i}-tier`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIERS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-start justify-end">
              <Button
                variant="ghost"
                size="icon"
                disabled={config.paytable.length <= 1}
                aria-label={`Remove ${rule.name}`}
                onClick={() => edit((d) => void d.paytable.splice(i, 1))}
              >
                <Trash2 />
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Button
        variant="outline"
        className="self-start"
        onClick={() =>
          edit((d) => {
            const sym = d.symbols[0]!.id;
            d.paytable.push({
              id: slugId('new prize', new Set(d.paytable.map((r) => r.id))),
              name: 'New prize',
              pattern: d.reels.map(() => sym),
              multiplier: 10,
              tier: 'MEDIUM',
            });
          })
        }
      >
        <Plus /> Add prize
      </Button>
    </div>
  );
}

// ---------- Bets & timing ----------

export function BetsEditor({ config, edit }: { config: GameConfig; edit: Edit }) {
  const [betsText, setBetsText] = useState(config.bets.join(', '));
  const parsed = betsText
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const betsError = parsed.length === 0 || parsed.some((b) => !Number.isInteger(b) || b <= 0) ? 'Enter positive whole numbers, separated by commas.' : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid max-w-md gap-1.5">
        <Label htmlFor="bets">Bet sizes (credits)</Label>
        <Input
          id="bets"
          value={betsText}
          aria-invalid={!!betsError}
          onChange={(e) => {
            setBetsText(e.target.value);
            const next = e.target.value
              .split(/[\s,]+/)
              .filter(Boolean)
              .map(Number);
            if (next.length && next.every((b) => Number.isInteger(b) && b > 0)) edit((d) => void (d.bets = [...new Set(next)].sort((a, b) => a - b)));
          }}
        />
        {betsError ? <p className="text-xs text-destructive">{betsError}</p> : <p className="text-xs text-muted-foreground">Players step through these with − and +.</p>}
      </div>
      <div className="grid gap-1.5">
        <Label>Reel stop times (ms from spin start)</Label>
        <div className="flex gap-2">
          {config.presentation.reelStopMs.map((ms, r) => (
            <Input
              key={r}
              className="w-24 tabular-nums"
              inputMode="numeric"
              aria-label={`Reel ${r + 1} stop time`}
              value={ms}
              onChange={(e) => edit((d) => void (d.presentation.reelStopMs[r] = intOr(e.target.value, 0)))}
            />
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Visual only: the result is decided by the server before the reels start.</p>
      </div>
    </div>
  );
}

// ---------- Raw JSON ----------

export function JsonEditor({ config, onApply }: { config: GameConfig; onApply: (c: GameConfig) => void }) {
  const [text, setText] = useState(() => JSON.stringify(config, null, 2));
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">The whole config as JSON. Apply to load it into the editor; the analysis then checks it.</p>
      <Textarea className="min-h-96 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="Config JSON" />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button
          onClick={() => {
            try {
              onApply(JSON.parse(text) as GameConfig);
              setError(null);
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Invalid JSON');
            }
          }}
        >
          Apply JSON
        </Button>
        <Button variant="outline" onClick={() => setText(JSON.stringify(config, null, 2))}>
          Reload from editor
        </Button>
      </div>
    </div>
  );
}
