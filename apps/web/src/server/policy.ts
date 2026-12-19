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

/**
 * Auto-approval. Right after an upload is checked, a job whose rows are clean enough is
 * decided, approved, previewed, released and closed out by the system, with no person in the
 * loop. It stops at Preview for a person when the preview finds merge-field problems.
 *
 * Each rulebook version opts in and sets its own threshold (New template, or the Auto-approval
 * section of a draft). This is only the master switch: false turns it off for every rulebook.
 *
 * Even above the threshold a job is never auto-approved when: it has a file-level problem or
 * a block_job rule, it is a re-upload of an earlier file, its client has no cost rates, or a
 * row that would be mailed has a blocker or a sensitive-data issue. Flagged rows that a rule
 * says to hold are held back (the "release clean, hold the rest" option), and the rest go on.
 */
export const AUTO_APPROVE_ENABLED = true;
