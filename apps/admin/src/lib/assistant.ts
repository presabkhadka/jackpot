import type { UIMessage } from 'ai';
import type { GameAnalysisResult } from '@jackpot/shared';

/** A config the assistant suggests. Shown as a card; the admin decides whether to load it. */
export interface Proposal {
  summary: string;
  config: unknown;
  analysis: GameAnalysisResult | null;
}

export type AssistantMessage = UIMessage<never, { proposal: Proposal }>;
