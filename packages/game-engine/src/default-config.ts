import type { GameConfig } from './config.js';

/**
 * Default "Classic Fruits" configuration (game version 1).
 *
 * Tuned with `pnpm analyze`; see docs/GAME_RULES.md for the resulting exact
 * RTP and hit frequency. Changing ANY number here changes the game math:
 * re-run the analysis and publish it as a new game version, never edit a live
 * version in place.
 */
export const DEFAULT_GAME_CONFIG: GameConfig = {
  symbols: [
    { id: 'CHERRY', name: 'Cherry' },
    { id: 'APPLE', name: 'Apple' },
    { id: 'LEMON', name: 'Lemon' },
    { id: 'ORANGE', name: 'Orange' },
    { id: 'WATERMELON', name: 'Watermelon' },
    { id: 'GRAPE', name: 'Grape' },
    { id: 'BELL', name: 'Bell' },
    { id: 'SEVEN', name: 'Seven' },
  ],
  reels: [
    { weights: { CHERRY: 18, APPLE: 16, LEMON: 15, ORANGE: 14, WATERMELON: 12, GRAPE: 11, BELL: 8, SEVEN: 6 } },
    { weights: { CHERRY: 16, APPLE: 16, LEMON: 15, ORANGE: 14, WATERMELON: 12, GRAPE: 12, BELL: 9, SEVEN: 6 } },
    { weights: { CHERRY: 14, APPLE: 17, LEMON: 16, ORANGE: 15, WATERMELON: 13, GRAPE: 12, BELL: 8, SEVEN: 5 } },
  ],
  bets: [1, 5, 10, 25, 50, 100, 250, 500, 1000],
  paytable: [
    { id: 'CHERRY_1', name: 'Cherry on reel 1', pattern: ['CHERRY', 'ANY', 'ANY'], multiplier: 2, tier: 'SMALL' },
    { id: 'CHERRY_2', name: 'Two cherries', pattern: ['CHERRY', 'CHERRY', 'ANY'], multiplier: 5, tier: 'SMALL' },
    { id: 'CHERRY_3', name: 'Three cherries', pattern: ['CHERRY', 'CHERRY', 'CHERRY'], multiplier: 10, tier: 'MEDIUM' },
    { id: 'APPLE_3', name: 'Three apples', pattern: ['APPLE', 'APPLE', 'APPLE'], multiplier: 15, tier: 'MEDIUM' },
    { id: 'LEMON_3', name: 'Three lemons', pattern: ['LEMON', 'LEMON', 'LEMON'], multiplier: 20, tier: 'MEDIUM' },
    { id: 'ORANGE_3', name: 'Three oranges', pattern: ['ORANGE', 'ORANGE', 'ORANGE'], multiplier: 25, tier: 'MEDIUM' },
    { id: 'WATERMELON_3', name: 'Three watermelons', pattern: ['WATERMELON', 'WATERMELON', 'WATERMELON'], multiplier: 30, tier: 'BIG' },
    { id: 'GRAPE_3', name: 'Three grapes', pattern: ['GRAPE', 'GRAPE', 'GRAPE'], multiplier: 40, tier: 'BIG' },
    { id: 'BELL_2', name: 'Two bells', pattern: ['BELL', 'BELL', 'ANY'], multiplier: 10, tier: 'SMALL' },
    { id: 'BELL_3', name: 'Three bells', pattern: ['BELL', 'BELL', 'BELL'], multiplier: 75, tier: 'BIG' },
    { id: 'SEVEN_3', name: 'Three sevens', pattern: ['SEVEN', 'SEVEN', 'SEVEN'], multiplier: 200, tier: 'JACKPOT' },
  ],
  presentation: { reelStopMs: [1500, 2000, 2500] },
};
