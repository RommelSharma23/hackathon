export type AutonomyLevel = 0 | 1 | 2 | 3;

/**
 * Earned autonomy: how much freedom autopilot has for one client and one kind of fix.
 * It grows as people keep accepting its suggestions and falls when they overrule it,
 * because the level is derived from the running accept rate, never stored as a one-way ratchet.
 *
 *   0  suggest only
 *   1  10+ decisions, 80%+ accepted
 *   2  30+ decisions, 90%+ accepted
 *   3  100+ decisions, 95%+ accepted
 */
export function autonomyLevel(accepted: number, overridden: number): AutonomyLevel {
  const total = accepted + overridden;
  if (total === 0) return 0;
  const rate = accepted / total;
  if (total >= 100 && rate >= 0.95) return 3;
  if (total >= 30 && rate >= 0.9) return 2;
  if (total >= 10 && rate >= 0.8) return 1;
  return 0;
}

export interface SuggestionOutcome {
  /** The issue offered a suggested fix. */
  hadSuggestion: boolean;
  status: 'open' | 'fixed' | 'waived';
  /** The suggestion was applied as-is. */
  applied: boolean;
}

/**
 * Was a suggestion accepted or overruled? Applying it counts as accepted. Fixing the same
 * issue some other way, or waiving it, counts as overruled. An issue still open at close
 * is neither: nobody has judged the suggestion yet.
 */
export function judgeSuggestion(o: SuggestionOutcome): 'accepted' | 'overridden' | null {
  if (!o.hadSuggestion) return null;
  if (o.applied) return 'accepted';
  if (o.status === 'fixed' || o.status === 'waived') return 'overridden';
  return null;
}
