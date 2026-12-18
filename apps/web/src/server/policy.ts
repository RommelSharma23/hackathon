/**
 * Approval policy, in one place.
 *
 * true:  a decision that would mail records with a sensitive-data issue (card, Aadhaar, PAN,
 *        SSN) needs a second, different approver, and such records can't be released late
 *        from the Exceptions page.
 * false: one supervisor or admin approval is enough, for every decision.
 *
 * Turn it back on when more than one person uses the app. A decision made while it was on
 * keeps the second approval it asked for.
 */
export const REQUIRE_SECOND_APPROVER = false;
