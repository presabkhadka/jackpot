import { z } from 'zod';

/** Wildcard used in paytable patterns: matches any symbol on that reel. */
export const ANY = 'ANY' as const;

export const WIN_TIERS = ['SMALL', 'MEDIUM', 'BIG', 'JACKPOT'] as const;
export type WinTier = (typeof WIN_TIERS)[number];

const symbolId = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]*$/, 'symbol ids are UPPER_SNAKE_CASE')
  .refine((s) => s !== ANY, `"${ANY}" is reserved for paytable wildcards`);

const positiveInt = z.number().int().positive();

export const symbolSchema = z.object({
  id: symbolId,
  name: z.string().min(1),
});

export const reelSchema = z.object({
  /** Integer weights; probability of a symbol = weight / sum(weights). */
  weights: z.record(symbolId, z.number().int().nonnegative()),
});

export const payRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** One entry per reel: a symbol id or "ANY". */
  pattern: z.array(z.union([symbolId, z.literal(ANY)])),
  /** Total payout relative to the bet (5 => bet 10 pays 50). */
  multiplier: positiveInt,
  tier: z.enum(WIN_TIERS),
});

export const presentationSchema = z.object({
  /** When each reel stops, in ms from the start of the spin. Visual only. */
  reelStopMs: z.array(z.number().int().nonnegative()),
});

export const gameConfigSchema = z
  .object({
    symbols: z.array(symbolSchema).min(2),
    reels: z.array(reelSchema).min(1),
    bets: z.array(positiveInt).min(1),
    paytable: z.array(payRuleSchema).min(1),
    presentation: presentationSchema,
  })
  .superRefine((cfg, ctx) => {
    const ids = new Set<string>();
    cfg.symbols.forEach((s, i) => {
      if (ids.has(s.id)) {
        ctx.addIssue({ code: 'custom', path: ['symbols', i, 'id'], message: `duplicate symbol "${s.id}"` });
      }
      ids.add(s.id);
    });

    cfg.reels.forEach((reel, r) => {
      let total = 0;
      for (const [sym, w] of Object.entries(reel.weights)) {
        if (!ids.has(sym)) {
          ctx.addIssue({ code: 'custom', path: ['reels', r, 'weights', sym], message: `unknown symbol "${sym}"` });
        }
        total += w;
      }
      if (total <= 0) {
        ctx.addIssue({ code: 'custom', path: ['reels', r, 'weights'], message: 'reel must have a positive total weight' });
      }
      if (!Number.isSafeInteger(total)) {
        ctx.addIssue({ code: 'custom', path: ['reels', r, 'weights'], message: 'total weight is too large' });
      }
    });

    const ruleIds = new Set<string>();
    cfg.paytable.forEach((rule, i) => {
      if (ruleIds.has(rule.id)) {
        ctx.addIssue({ code: 'custom', path: ['paytable', i, 'id'], message: `duplicate rule "${rule.id}"` });
      }
      ruleIds.add(rule.id);
      if (rule.pattern.length !== cfg.reels.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['paytable', i, 'pattern'],
          message: `pattern has ${rule.pattern.length} entries but the game has ${cfg.reels.length} reels`,
        });
      }
      if (rule.pattern.every((p) => p === ANY)) {
        ctx.addIssue({ code: 'custom', path: ['paytable', i, 'pattern'], message: 'pattern cannot be all wildcards' });
      }
      rule.pattern.forEach((p, r) => {
        if (p !== ANY && !ids.has(p)) {
          ctx.addIssue({ code: 'custom', path: ['paytable', i, 'pattern', r], message: `unknown symbol "${p}"` });
        }
      });
    });

    if (new Set(cfg.bets).size !== cfg.bets.length) {
      ctx.addIssue({ code: 'custom', path: ['bets'], message: 'bets must be unique' });
    }
    const maxPayout = Math.max(...cfg.bets) * Math.max(...cfg.paytable.map((r) => r.multiplier));
    if (!Number.isSafeInteger(maxPayout)) {
      ctx.addIssue({ code: 'custom', path: ['bets'], message: 'max bet x max multiplier overflows a safe integer' });
    }

    if (cfg.presentation.reelStopMs.length !== cfg.reels.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['presentation', 'reelStopMs'],
        message: 'need one stop time per reel',
      });
    }
  });

export type SymbolDef = z.infer<typeof symbolSchema>;
export type ReelDef = z.infer<typeof reelSchema>;
export type PayRule = z.infer<typeof payRuleSchema>;
export type GameConfig = z.infer<typeof gameConfigSchema>;

export class InvalidGameConfigError extends Error {
  constructor(public readonly issues: z.core.$ZodIssue[]) {
    super(`Invalid game configuration:\n${issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')}`);
    this.name = 'InvalidGameConfigError';
  }
}

/** Parse and validate unknown input (e.g. JSONB from the DB) into a GameConfig. Throws on any problem. */
export function validateConfig(input: unknown): GameConfig {
  const result = gameConfigSchema.safeParse(input);
  if (!result.success) throw new InvalidGameConfigError(result.error.issues);
  return result.data;
}
