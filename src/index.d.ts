export interface BCDiceOptions {
  /** URL of the complete distribution-matched static assets directory (including the final /). */
  assetBaseURL: URL | string;
  /** Optional transport adapter. The app/service worker is responsible for persistent caching. */
  fetch?: typeof globalThis.fetch;
}

export interface GameSystem {
  id: string;
  name: string;
  help: string;
}

export interface DiceDetail {
  kind: string;
  sides: number;
  value: number;
}
export interface RollResult {
  text: string;
  rands: number[];
  detailedRands: DiceDetail[];
  secret: boolean;
  success: boolean;
  failure: boolean;
  critical: boolean;
  fumble: boolean;
}

export interface BCDiceEngine {
  /** Upstream BCDice version, not the npm package version. */
  readonly version: string;
  readonly distribution: string;
  /** IDs only. No per-game network requests are made. */
  listSystems(): readonly string[];
  loadGameSystem(id: string): Promise<GameSystem>;
  help(id: string): Promise<GameSystem>;
  /** null means BCDice did not recognize this command. */
  roll(id: string, command: string): Promise<RollResult | null>;
}

/** Browser or Web Worker. Instantiate at most once in each realm. */
export function createBCDice(options: BCDiceOptions): Promise<BCDiceEngine>;

/** Identifies this immutable WASM and static asset distribution. */
export const distribution: string;
