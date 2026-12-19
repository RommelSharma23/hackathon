# System design: MailPilot

Extracted from the repository at commit `f17c663` (branch `main`). Every claim points at a file or symbol. Anything not directly visible in code or config is marked **[INFERRED]**.

There is no README, Dockerfile, CI config or `.github/` directory in the repo, so the product intent below comes from code comments and the schema header (`supabase/migrations/20261218000000_init_schema.sql:1`, which cites a `feature-map.md` that is **not in the repo**).

---

## 1. High-level summary and runtime topologies

**What it is.** A web tool for a mail-production shop. An operator uploads a client's CSV, the system maps it onto a print template's fields, validates it against a versioned per-client rulebook, lets people fix or waive issues, costs the release options, gets approval, previews the mail pieces, releases an output pack (clean CSV, exceptions CSV, audit report in a ZIP), and closes the job out. The steps are named in comments as steps 1-9 (`apps/web/src/server/run-checks.ts:229`, `workflow.ts:464-694`).

**Stack.** A pnpm monorepo (`pnpm-workspace.yaml`: `apps/*`, `packages/*`):

| Piece | Tech | Evidence |
|---|---|---|
| `apps/web` | Next.js 15 App Router, React 19, Tailwind 4, server actions + two route handlers | `apps/web/package.json` |
| `packages/rules-engine` | Pure TypeScript, `zod` | `packages/rules-engine/package.json` |
| `packages/job-logic` | Pure TypeScript (cost model, preview, autonomy) | `packages/job-logic/package.json` |
| Database + file storage | Supabase (Postgres, Storage) via `@supabase/supabase-js` | `apps/web/src/server/supabase.ts` |
| LLM | Anthropic SDK, or Gemini over raw `fetch` | `apps/web/src/server/llm.ts` |

**Runtime topology.** There is **one deployable process**: the Next.js server. Nothing else runs.

```mermaid
flowchart LR
  B[Browser] -->|HTML, server actions, 2 GET routes| N[Next.js server<br/>apps/web]
  N -->|service-role key, PostgREST| P[(Supabase Postgres)]
  N -->|service-role key| S[(Supabase Storage<br/>5 private buckets)]
  N -->|ANTHROPIC_API_KEY or GEMINI_API_KEY| L[Claude API or<br/>Gemini API]
  N --- R[packages/rules-engine]
  N --- J[packages/job-logic]
```

What is *not* there, checked by search:

- **No workers, queues or cron jobs.** Every operation, including CSV checking, runs inside the request that triggered it (`upload-csv.ts:113` awaits `runChecks`).
- **No CLIs** beyond `package.json` scripts: `dev`, `test`, `db:reset` (`supabase db reset`), `db:types`.
- **No watched-folder poller.** The schema has `watched_folders` and `job_source = 'watched_folder'`, but no code references either (`grep` finds none). Only `source: 'manual'` is ever written (`upload-csv.ts:86`).
- **No Supabase Edge Functions.** `.vscode/settings.json` enables Deno for `supabase/functions`, but that directory doesn't exist.
- **No deployment target is defined.** See §6.

Local development layout **[INFERRED]** from `.env.example` (`SUPABASE_URL=http://127.0.0.1:54321`): `supabase start` for the local stack, `pnpm dev` for Next. The root `.env` is loaded by custom code in `apps/web/next.config.ts:6-13`, because Next only reads `apps/web/.env*`.

---

## 2. Directory-to-module responsibility map

```
apps/web/
  next.config.ts         loads repo-root .env; transpilePackages for both libs; server-action body limit 10mb
  src/app/               routes (pages + 'use server' action files)
  src/components/        app-header, top-nav, job-shell (UI shell only)
  src/lib/format.ts      display helpers
  src/server/            ALL business logic and data access ('server-only')
packages/
  rules-engine/          CSV row -> template fields mapping; validation checks; rulebook conflict check
  job-logic/             release-strategy costing, preview/edge-case picking, earned-autonomy levels
supabase/
  migrations/            3 SQL migrations (schema, grants, auto-approval columns)
  seed.sql               dev data: 5 users, 1 client, 1 published rulebook
samples/                 demo CSVs, a template HTML, a spec PDF, field list
.mcp.json                MCP servers for the developer's tooling (Supabase, GitHub), not the app
```

### `apps/web/src/app/` (routes)

| Route | Purpose | Files |
|---|---|---|
| `/` | redirects to `/dashboard` | `page.tsx` |
| `/dashboard` | metrics, job list, **CSV upload**, "acting as" picker | `dashboard/page.tsx`, `actions.ts` (`uploadCsv`, `actAs`) |
| `/jobs/[id]/summary` | health score after checks (step 3) | `summary/page.tsx` |
| `/jobs/[id]/resolve` | fix, waive, recheck issues (step 4) | `resolve/page.tsx`, `resolve/actions.ts` |
| `/jobs/[id]/decide` | choose a release strategy with cost comparison (step 5) | `decide/page.tsx` |
| `/jobs/[id]/approve` | approval (step 6) | `approve/page.tsx` |
| `/jobs/[id]/preview` | rendered edge-case pieces (step 7) | `preview/page.tsx` |
| `/jobs/[id]/release` | release + **GET `/release/download`** (step 8) | `release/page.tsx`, `release/download/route.ts` |
| `/jobs/[id]/close` | close-out memo (step 9) | `close/page.tsx` |
| `/jobs/[id]/actions.ts` | server actions for decide / reopen / approve / preview / release / close | |
| `/exceptions` | queue of held records from released jobs; late release | `exceptions/*`, **GET `/exceptions/download`** |
| `/flow-design` | rulebook list, rule editor, PDF/text rule extraction, publish | `flow-design/page.tsx`, `[rulebookId]/*` |
| `/flow-design/new` | "New template": client + template + fields + starter rules | `new/*` |

### `apps/web/src/server/` (business logic)

| Module | Responsibility |
|---|---|
| `supabase.ts` | `db()` service-role singleton; `must()` unwraps errors; `fetchAll()` pages past PostgREST's 1,000-row cap |
| `acting-as.ts` | "who is acting" (no login); cookie `acting_as`; currently locked to admin |
| `guarded.ts` | `guardedRedirect()`: wraps every form action (user lookup, error → `?error=`, notice → `?notice=`, open-redirect guard) |
| `policy.ts` | two code-level switches: `REQUIRE_SECOND_APPROVER`, `AUTO_APPROVE_ENABLED` |
| `upload-csv.ts` | parse CSV, pick rulebook, dedupe by hash, create job, store file, run checks, try auto-approve. Also defines `UserError` |
| `run-checks.ts` | `loadRuleset`, `runChecks` (steps 1-3), `healthScore`, column profiling |
| `autopilot.ts` | `autoApproveJob`: for clean jobs, system decision + approval, then preview, release and close-out (stops at Preview on merge-field problems) |
| `extract-pdf.ts` | `extractFromPdfs`: AI reads records out of PDFs into a template's columns; drafts kept in `job-files` for review on `/extract/[id]` |
| `auto-approval-config.ts` | per-rulebook-version auto-approve settings (read, parse, save), tolerant of the migration not being applied |
| `workflow.ts` | steps 5-8: job context, cost compare, decision, approval, preview, release, output pack ZIP |
| `resolve.ts` | step 4: edit, apply suggestion, waive, **recheck**, issue loading, signed source links |
| `exceptions.ts` | late handling of held records after release |
| `closeout.ts` | step 9: close-out memo, client actions, earned-autonomy update |
| `flow-design.ts` | rulebook drafts, rules CRUD, reference lists, template fields/file, publish |
| `extract-rules.ts` | LLM rule extraction from a PDF or plain text, with validation of model output |
| `new-template.ts` | one-shot creation of client, rates, template, version, fields, rulebook, starter rules |
| `rule-score.ts` | back-test a rulebook version against past jobs' original rows |
| `explain.ts` | plain-English rule explanations (LLM) with in-memory cache |
| `llm.ts` | the only LLM gateway: Claude and Gemini adapters |
| `metrics.ts` | dashboard aggregates |
| `field-lines.ts` | parser for the "fields" textarea in New template |

### `packages/` (pure logic, unit-tested with vitest)

- **`rules-engine`**: `applyMapping`, `runValidation`, `validateRuleParams`, `checkRulebook` (`index.ts`). Check registry in `src/checks.ts`.
- **`job-logic`**: `compareStrategies`, `releaseSet`, `DEFAULT_ASSUMPTIONS` (`cost.ts`); `pickEdgeCases`, `renderPiece`, `mergeFieldProblems` (`preview.ts`); `autonomyLevel`, `judgeSuggestion` (`autonomy.ts`).
- Tests: `packages/*/tests/*.test.ts`. Nothing tests `apps/web` (no test script in `apps/web/package.json`).

**Dependency direction.** `app/` → `server/` → `packages/*`. The packages know nothing about Supabase. The `server/` modules import each other freely (see §7).

---

## 3. Core data flows

The three busiest paths: **(A) upload and check a CSV**, **(B) decide → approve → release**, **(C) author and publish a rulebook with AI extraction**.

### A. Upload CSV → checked job (with optional auto-approval)

Entry: `uploadCsv` in `app/dashboard/actions.ts` → `createJobFromCsv` (`upload-csv.ts:14`).

```mermaid
sequenceDiagram
  actor Op as Operator
  participant UI as dashboard form
  participant A as uploadCsv action
  participant U as createJobFromCsv
  participant R as runChecks
  participant E as rules-engine
  participant DB as Supabase Postgres
  participant ST as Storage job-files
  participant AP as autoApproveJob

  Op->>UI: choose template + .csv
  UI->>A: FormData (limit 10mb)
  A->>A: getActingUser() (admin-locked)
  A->>U: rulebookId, file
  U->>U: validate: .csv, non-empty, header, <= MAX_CSV_ROWS
  U->>DB: latest 'published' rulebook_version for rulebook
  U->>DB: job_files by sha256 + client (duplicate check)
  U->>DB: insert jobs (status=uploaded, duplicate_of_job_id)
  U->>ST: upload {client}/{job}/{file}
  U->>DB: insert job_files
  U->>R: runChecks(jobId, headers, rows)
  R->>DB: jobs.status = checking; load approved/edited rules + reference_lists
  R->>E: applyMapping per row, runValidation (zod-parsed params)
  R->>DB: insert records, issues (batches of 500), column_profiles
  R->>DB: records.status=flagged; jobs.status=summary + health_score
  Note over U: on any throw: delete the job row (cascade), rethrow
  U->>AP: autoApproveJob (never throws)
  AP->>DB: if enabled + thresholds met: decision, approval(approved, approver null), jobs.status=previewing
  U-->>A: jobId, autoApproved
  A-->>Op: redirect to /approve (auto) or /summary
```

Notable details:
- Rule selection: only `status='published'` rulebook versions; only rules with `review_status in ('approved','edited')` (`run-checks.ts:196`).
- A rulebook mapping a CSV column that is missing from the file becomes a **file-level blocker issue** (`record_id: null`) and caps the health score at 50 (`run-checks.ts:249-311`).
- Health score = `100 × (1 − Σ worst-severity weight / records)`, weights blocker 1, warning 0.4, info 0.1 (`SEVERITY_WEIGHT`, `healthScore`).
- Auto-approval refuses when: disabled globally or per version, job isn't `summary`, duplicate upload, `jobBlocked`, clean % below threshold, any to-be-mailed row has a blocker, or any to-be-mailed row has a `pii` issue (`autopilot.ts:36-60`).

### A2. PDFs → review → CSV → checked job

Entry: the same Dashboard box. When the upload is PDFs (up to 20, 10 MB each), `uploadCsv` calls `extractFromPdfs` (`extract-pdf.ts`) instead of `createJobFromCsv`.
- Columns come from the published template's CSV header (`readHeaders`); its first sample row is sent as the format example for each column.
- One `generateJsonFromPdf` call per PDF, three at a time. A PDF may hold one record (a bill) or many (a register); the AI returns all it finds, every value as a string copied as printed, plus `unsure` columns and the page. `normalizeExtraction` and `flagRecordCounts` (`packages/job-logic/src/extraction.ts`) keep only template columns, report PDFs with no record, and flag a multi-record PDF in a batch of single-record ones.
- The draft (rows, per-PDF counts, failures) and the PDFs go to `job-files` under `extractions/{id}/`; no database table. Audit: `pdf.extracted`.
- `/extract/[id]` shows an editable grid (unsure cells yellow, blank required cells magenta). Save rewrites the draft; Download CSV serves `rowsToCsv` of the saved rows; Create job builds the CSV in the template's delimiter and calls `createJobFromCsv`, so checks, re-upload detection and auto-approval apply unchanged. Audit: `job.created_from_pdf`. A draft that made a job is locked to it.
- This is the one path that sends record values to the AI provider (the PDF itself). It runs only on a person's upload, and the upload box says so.
- **Per-template settings** (`pdf-settings.ts`, column `rulebook_versions.pdf_extraction`, migration `20261220000100_pdf_extraction.sql`): on/off (**off by default**), a "label on the PDF" per column, extra instructions, and an AI model for this template's PDFs (Claude only; '' = app default). Edited on the rulebook page under **Reading from PDF** in a draft, live on publish, carried into new drafts (`pdfSettingsOf` in `flow-design.ts`), like auto-approval. Before the migration every template reads as off. The Dashboard marks templates that accept PDFs with "· PDF". Audit: `rulebook.pdf_settings_set` (counts and model only).

### B. Decide → approve → preview → release (steps 5-8)

Entries: `decideAction`, `approvalAction`, `confirmPreviewAction`, `releaseAction` in `app/jobs/[id]/actions.ts`; logic in `workflow.ts`. Each runs through `guardedRedirect`.

```mermaid
sequenceDiagram
  actor Op as Person
  participant G as guardedRedirect
  participant W as workflow.ts
  participant JL as job-logic
  participant DB as Postgres
  participant ST as Storage outputs

  Op->>G: decide (strategy, rationale, assumptions)
  G->>W: createDecision
  W->>DB: loadJobContext (records, issues, risks)
  W->>W: refuse if status not summary/resolving/deciding, stale edits, jobBlocked, empty rationale for release_all with blockers
  W->>JL: compareStrategies(risks, cost_rates, assumptions)
  W->>DB: insert decisions; insert approvals (order 1, +2 only if policy needs it)
  W->>DB: jobs.status = awaiting_approval; audit_log
  Op->>G: approve
  G->>W: decideApproval
  W->>DB: actor role must be supervisor/admin; second approver != first
  W->>DB: approvals.status; next job status (previewing | held | rejected | resolving)
  Op->>G: confirm preview
  W->>DB: jobs.status = releasing (needs reason if merge-field problems)
  Op->>G: release (checkbox)
  G->>W: releaseJob
  W->>W: releaseSet(strategy, risks) -> released / held
  W->>ST: upload output-pack.zip (clean.csv, exceptions.csv, audit-report.txt), upsert
  W->>DB: insert releases (job_id unique); records -> released / held; jobs.status = released; audit_log
```

State machine, from the status updates in the code (enum `job_status`, `init_schema.sql:21`):

```mermaid
stateDiagram-v2
  [*] --> uploaded
  uploaded --> checking
  checking --> summary
  summary --> resolving: first edit
  resolving --> resolving: recheck
  summary --> awaiting_approval: decide
  resolving --> awaiting_approval: decide
  summary --> previewing: auto-approve
  awaiting_approval --> previewing: approved (release_all/partial)
  awaiting_approval --> held: approved hold_all
  awaiting_approval --> rejected: approved reject
  awaiting_approval --> resolving: approval rejected / reopen
  previewing --> releasing: preview confirmed
  previewing --> resolving: reopen
  releasing --> released
  released --> closed
  held --> closed
  rejected --> closed
```

`rechecking`, `deciding` and `uploaded → checking` exist in the enum; only `checking` is written by code, and `rechecking` / `deciding` appear only in the `EDITABLE` list (`resolve.ts:9`) **[INFERRED: reserved or leftover states]**.

### C. Author a rulebook: draft → AI-extracted rules → review → publish

Entries in `app/flow-design/[rulebookId]/actions.ts`; logic in `flow-design.ts`, `extract-rules.ts`, `rule-score.ts`.

```mermaid
sequenceDiagram
  actor Op as Admin
  participant F as flow-design actions
  participant X as extract-rules.ts
  participant L as llm.ts
  participant API as Claude / Gemini
  participant DB as Postgres
  participant ST as Storage rulebooks
  participant RE as rules-engine

  Op->>F: start draft
  F->>DB: copy latest published version, its rules, reference_lists
  Op->>F: upload spec PDF (<=15MB) or type requirements
  F->>X: extractRulesFromPdf / convertTextToRules
  X->>L: generateJsonFromPdf / generateJson (timeout, maxTokens cap)
  L->>API: PDF (base64) or text prompt
  API-->>L: JSON (fence-stripped by jsonOnly)
  X->>RE: checkRulebook on each candidate (params schema, unknown fields)
  X->>ST: store the PDF; insert source_documents
  X->>DB: insert rules (review_status=pending, confidence, page, quote); audit_log
  Op->>F: approve/reject each rule, edit params
  Op->>F: publish
  F->>RE: checkRulebook(all rules): errors block publish
  F->>DB: version -> published; previous published -> retired; template_version likewise; audit_log
```

Mapped by `explain.ts` and `rule-score.ts`: "Why flagged?" text (LLM, cached per process) and a back-test that re-runs a version's rules over `original_data` of past jobs. Both are on-demand and read-only against the DB.

---

## 4. Storage layer

### 4.1 Postgres (Supabase)

Schema in `supabase/migrations/`. 3 migrations, applied by `supabase db reset` (`package.json:db:reset`); seed from `supabase/seed.sql`.

| Domain | Tables | Notes |
|---|---|---|
| People / tenants | `users`, `clients` | `users.role` enum: admin, supervisor, operator, account_manager. `clients.code` unique |
| Template Configuration | `templates`, `template_versions`, `template_fields`, `rulebooks`, `rulebook_versions`, `source_documents`, `rules`, `reference_lists` | Versions with `status` draft / in_review / published / retired. `rulebooks.client_id` null = global base; `parent_rulebook_id` for inheritance **[INFERRED: unused]** |
| Job run | `jobs`, `job_files`, `column_profiles`, `records`, `issues` | `records.data` = mapped values, `original_data` = raw row (both `jsonb`). Row limits (≤ 1000) enforced by CHECK constraints |
| Resolve / decide | `record_edits`, `waivers`, `decisions`, `approvals`, `releases`, `close_outs` | `waivers.reason` CHECK ≥ 10 chars; `releases.job_id` UNIQUE; `approvals` UNIQUE `(decision_id, approval_order)`; `job_files.job_id` UNIQUE |
| Settings / audit | `autonomy_stats`, `cost_rates`, `audit_log` | `autonomy_stats` UNIQUE `(client_id, check_type)`; `cost_rates.client_id` UNIQUE |
| Added later | `rulebook_versions.auto_approve_enabled`, `auto_approve_min_clean_pct` | migration `…0200`, CHECK 50-100 |

Constraints that carry business rules: the `rules` CHECK (a mapping rule needs `source_column` + `target_field`; a validation rule needs `check_type`), `job_files.file_name like '%.csv'`, `jobs.record_count between 0 and 1000`.

**Schema tables with no code reference** (search of `apps/` and `packages/`): `watched_folders`, `previews`, `comments`; columns `records.record_hash`, `records.is_seed`. Check types `data_type`, `date`, `unique`, `lookup`, `trailer_total`, `template_match` are in the enum but not in the `checks` registry (`checks.ts`: only 10 implemented), so a rule using one fails with `UnsupportedCheckError` when a job runs.

**Typing.** The DB client is untyped (`SupabaseClient<any,…>`, `supabase.ts:5`). `pnpm db:types` writes to `packages/db-types/database.ts`, a package that doesn't exist. Result shapes are hand-cast (`as {…}`) throughout `server/`.

### 4.2 Object storage (Supabase Storage, all private)

Created in the init migration: `templates`, `rulebooks`, `job-files`, `previews`, `outputs`.

| Bucket | Written by | Path |
|---|---|---|
| `job-files` | `upload-csv.ts:96`; `extract-pdf.ts` | `{clientId}/{jobId}/{fileName}`; PDF extractions under `extractions/{id}/` (`draft.json`, `pdf/`) |
| `outputs` | `workflow.ts:809` (pack), `exceptions.ts:251` (late CSV) | `{clientId}/{jobId}/output-pack.zip` |
| `templates` | `flow-design.ts:394`, `new-template.ts:134` | per-client/template path |
| `rulebooks` | `extract-rules.ts:141` (spec PDFs) | read back via 1-hour signed URLs (`resolve.ts:216`) |
| `previews` | no writer found | **[INFERRED: unused; previews are rendered on the fly]** |

### 4.3 Caches and queues

- **Queues: none.**
- **Caches:** one, `explain.ts`: a process-local `Map` on `globalThis.__ruleExplanations`, keyed by rule id, never invalidated. A rule edited after its explanation was cached will show stale wording until restart **[INFERRED from code; no invalidation path found]**. There's no HTTP caching: downloads set `cache-control: no-store`.

### 4.4 External APIs

| API | Caller | Data sent | Config |
|---|---|---|---|
| Anthropic Messages | `llm.ts:askClaude` | spec PDF (base64) or rule-level text prompts | `LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` |
| Gemini `generateContent` | `llm.ts:askGemini` | same | `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_MODEL` |
| Supabase REST/Storage | `supabase.ts` | everything | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` |

LLM use is limited to: PDF → rules, plain text → rules (`extract-rules.ts`), rule explanations (`explain.ts`), close-out memo wording (`closeout.ts:82`). `llm.ts` documents a policy that prompts carry "rule-level facts and counts only", never record values, client or job names. The PDF path does send the client's spec document, gated on an explicit user upload.

---

## 5. Auth, tenancy, permissions, config and secrets

### 5.1 Authentication: none

There is no login. `getActingUser()` (`acting-as.ts:25`) returns the first active user whose role equals `LOCKED_ROLE`, hard-coded to `'admin'` (`acting-as.ts:22`). The cookie-based picker (`acting_as`, httpOnly, 30 days) is dead code while that constant is set; `isActingLocked` hides it in the UI **[INFERRED]**. The comment calls this "TEMPORARY".

Consequence: **every visitor who can reach the server acts as the admin**, and all server actions and both download routes are callable without credentials. `guardedRedirect` checks only that an acting user exists.

### 5.2 Authorization

Role checks in code are minimal:

| Check | Where |
|---|---|
| Approver must be `supervisor` or `admin` | `workflow.ts:605` |
| Second approver ≠ first (only if a 2nd approval exists) | `workflow.ts:619-623` |
| Auto-approval writes `approver_id = null` | `autopilot.ts:76` |
| Nothing else is role-gated | Template Configuration, release, waive, close and exceptions have no role check **[INFERRED from absence]** |

Policy switches in `policy.ts`:
- `REQUIRE_SECOND_APPROVER = false`: when true, releasing rows with a `pii` issue needs two different approvers, and held PII records can't be released late (`exceptions.ts:89`). **Currently off.** The two-approver machinery is dormant (commit `c03c77a`, "Require only one approval for now").
- `AUTO_APPROVE_ENABLED = true`: master switch; each rulebook version also opts in (default off).

### 5.3 Tenancy

Single deployment, shared database. "Tenant" = `clients` row. Isolation is **by foreign key only**: `jobs.client_id`, `rulebooks.client_id`, `cost_rates.client_id`. No query is scoped to a user's allowed clients, because users have no client membership (no such table). Everyone sees every client's data. A few client-scoped lookups exist for correctness rather than security (duplicate-file check is per client, `upload-csv.ts:69-76`).

### 5.4 Database access boundary

- RLS is enabled on every `public` table with **no policies** (`init_schema.sql`, the `do $$` block), and `…0100_grant_service_role.sql` grants privileges to `service_role` only, with `anon`/`authenticated` deliberately not granted. So the browser can't reach tables through Supabase directly.
- All access therefore flows through `db()` using the **service-role key**, which bypasses RLS. `server-only` import in `supabase.ts` keeps it out of client bundles. Security rests entirely on the Next.js server being the only caller, i.e. on §5.1.

### 5.5 Config and secrets

| Variable | Used in | Secret? |
|---|---|---|
| `SUPABASE_URL` | `supabase.ts` | no |
| `SUPABASE_SERVICE_ROLE_KEY` | `supabase.ts` | **yes**, full DB bypass |
| `MAX_CSV_ROWS` (default 1000) | `upload-csv.ts:11` | no. Note the DB CHECK is a hard 1000, so raising it above 1000 just moves the failure to the insert |
| `LLM_PROVIDER`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_MODEL`, `GEMINI_MODEL` | `llm.ts` | keys are secret |

`.env` and `.env.*` are git-ignored except `.env.example` (`.gitignore`). `.mcp.json` is committed and contains a Supabase `project_ref`; it carries no key, but it does identify a hosted project **[INFERRED: developer tooling, not app runtime]**. `watched_folders.credentials_secret_name` suggests secrets were planned to live in a secret manager, though nothing reads it.

Hard-coded config that behaves like settings: `policy.ts` flags, `LOCKED_ROLE`, `DEFAULT_ASSUMPTIONS` (hold 1 day, reject 3 days, bad-mail rates 1 / 0.2 / 0), LLM timeouts and `maxTokens` in `llm.ts`, upload size caps (PDF 15 MB, template 20 MB, server-action body 10 MB).

---

## 6. Failure modes, retries, idempotency, observability, deployment

### 6.1 Failure handling

- **User-facing errors:** `UserError` (defined in `upload-csv.ts:9`) carries safe messages; `guardedRedirect` shows these verbatim and wraps anything else as "Something went wrong: …" (`guarded.ts:39`). Page-level error boundaries: none found (`error.tsx` absent).
- **Fail-before-write:** `runValidation` parses every rule's params up front, so a bad rule throws before any record is inserted (`engine.ts:57-63`, comment at `run-checks.ts:245`).
- **Compensation instead of transactions.** Supabase JS has no multi-statement transaction, so multi-step writes are manual:
  - `createJobFromCsv` deletes the `jobs` row (cascade) if storage upload, `job_files` insert or `runChecks` fails (`upload-csv.ts:114-118`). The uploaded storage object is **not** removed.
  - `createTemplate` deletes inserted roots in reverse on failure (`new-template.ts:167`).
  - `autoApproveJob` is wrapped to never throw, and sits outside the cleanup `try` so a refusal can't delete a good job (`upload-csv.ts:120`).
- **LLM failures:** `generateText` returns `null` and callers fall back; the JSON helpers return `{ok:false, reason}` with specific reasons (refusal, max_tokens, timeout, auth, rate limit) (`llm.ts:114-124`). The Anthropic SDK is set to `maxRetries: 2`; Gemini retries once after 3 s on 429/503 (`llm.ts:133`). Timeouts: 120 s for PDFs, 60 s for JSON, 45 s for text.
- **Missing migration tolerated:** `readAutoApproval` returns "off" if the new columns don't exist; saving shows a message telling the user to run the SQL (`auto-approval-config.ts`).

### 6.2 Idempotency and concurrency

| Operation | Guard | Gap |
|---|---|---|
| Release | `releases.job_id` UNIQUE, `release` pre-check, `status==='releasing'` check, ZIP uploaded with `upsert` | Check-then-act race: two concurrent clicks can both pass the pre-check; the second `releases` insert then fails, after the records/ZIP work has run. The status flip happens last |
| Approve | `mine.status !== 'pending'` check; `approvals` unique per `(decision_id, order)` | Read-modify-write, no row lock |
| Upload | SHA-256 per client marks `duplicate_of_job_id` | Flags re-uploads but doesn't block them; auto-approval declines them |
| Late release | `status === 'held'` precondition on records | Same check-then-act pattern |
| Recheck | Re-derives issues by key `(rule_id, field, message)` (`resolve.ts`); fixes, reopens, inserts diffs | Idempotent by design; no lock against concurrent edits |
| Template/rule create | unique constraints → friendly `UserError` | n/a |

Edit staleness is enforced: `createDecision` refuses if any `record_edits` is newer than the latest `job.rechecked` audit row (`workflow.ts:434-444`). That makes `audit_log` a **functional dependency**, not just a log.

### 6.3 Observability

- **Audit trail:** `audit_log` rows for decisions, approvals, edits, waivers, rechecks, releases, rulebook changes, close-outs, auto-approval. Each module defines its own copy of an `audit()` helper (`workflow.ts`, `resolve.ts`, `exceptions.ts`, `flow-design.ts`, `new-template.ts`, `closeout.ts`).
- **Release audit report:** generated into the ZIP as `audit-report.txt` (`workflow.ts:777-802`).
- **No application logging, metrics export, tracing or error reporting** (no logger, Sentry, OpenTelemetry). Only the dashboard (`metrics.ts`) summarises job data. Errors from server actions are shown to the user and not recorded anywhere.

### 6.4 Deployment and CI entry points

**None defined.** No Dockerfile, no `.github/workflows`, no `vercel.json`, no deploy scripts. What exists:

- `pnpm dev` → `next dev`; `pnpm -r test` → vitest in the two packages; `apps/web` has `build`, `start`, `typecheck` scripts.
- `supabase db reset` for local DB. Production migration mechanism is not defined; `NEEDS_MIGRATION` tells users to paste SQL into the Supabase SQL editor, so migrations may be applied by hand **[INFERRED]**.
- `next.config.ts` reads the repo-root `.env` by relative path from `process.cwd()`; it will find nothing when the app is started from another directory, or in a platform that injects env vars **[INFERRED; harmless if variables are injected]**.

---

## 7. Architectural debt, coupling hotspots, undocumented invariants

### 7.1 Debt (ordered by risk)

1. **No authentication, service-role everywhere.** Anyone reaching the app is admin (§5.1). The two-approver control is off (`policy.ts`), so today a single anonymous request chain can decide, approve and release a job. Rows were designed for logins ("App rule (no login yet)" in `init_schema.sql`), but the app layer never grew them.
2. **Request-bound processing with no limits on wall-clock.** CSV checking, rule back-testing and the PDF→LLM call all run inside server actions. With the 1,000-row cap this is fine; serverless timeouts could cut `runChecks` mid-way **[INFERRED]**, leaving a job stuck in `checking` (the cleanup only runs on a thrown error, not a killed process).
3. **Non-atomic multi-step writes** (see §6.1). Specific windows:
   - `releaseJob`: ZIP is uploaded, then `releases` inserted, then record statuses updated in chunks of 200, then job status. A crash between steps leaves a stored pack with a job still `releasing`, or a `releases` row with some records still `clean`/`flagged`.
   - `createDecision`: inserts `decisions`, then `approvals`, then the job status. A failure after the first leaves an orphan decision.
   - `autoApproveJob` finds its decision with "latest by `created_at`" rather than using the id returned by `createDecision` (`autopilot.ts:64-66`), which returns nothing.
4. **Dead/dormant schema and states:** `watched_folders`, `previews`, `comments`, `record_hash`, `is_seed`, `job_source='watched_folder'`, `parent_rulebook_id`, `in_review` status, `rechecking`/`deciding` states, 6 unimplemented check types, `edit_source` values `autopilot` and `bulk`. Rules using unimplemented types are creatable via the UI (`flow-design.ts:253` validates against `ALL_CHECK_TYPES`, not `IMPLEMENTED_CHECK_TYPES`), though `publishDraft` runs `checkRulebook`, which calls `validateRuleParams` and flags them **[INFERRED from `engine.ts:21-23`, not traced end to end]**.
5. **Untyped DB layer.** Hand-written casts at every call site; schema drift won't be caught by `tsc` (`db:types` target doesn't exist).
6. **No tests above the libraries.** `packages/*/tests` cover the engine, cost model, autonomy and rulebook check. The workflow state machine, approvals, release pack, recheck diffing and auto-approval rules have none.
7. **Stale comments and docs:** `extract-rules.ts:120` says "with Gemini" while the provider is configurable and defaults to Claude; `feature-map.md` is cited but absent; no README.
8. **Fan-out queries:** `loadJobContext` loads every record and issue for a job, and it's called from loaders on each page and again in `createDecision`, `autoApproveJob` and `releaseJob`. Fine at 1,000 rows. `metrics.ts` pulls whole `jobs`, `record_edits`, `waivers` and `issues` tables via `fetchAll`, so the dashboard cost grows with all-time history.

### 7.2 Coupling hotspots

- **`workflow.ts` (518 lines)** owns steps 5-8, the output-pack format, and the audit report text. `autopilot.ts`, `exceptions.ts` and the job pages all depend on its `loadJobContext`.
- **`upload-csv.ts` hosts `UserError`**, which ~12 modules import, so error typing depends on the upload module. Also creates a cycle: `upload-csv → autopilot → workflow → upload-csv` (`workflow.ts:337`). It works because the cycle only crosses function bodies and a class used at call time.
- **Rule evaluation is duplicated** between `run-checks.ts` (initial), `resolve.ts:recheckJob` and `exceptions.ts` (single-record recheck), each re-implementing the "issue identity = `(rule_id, field, message)` → fix / reopen / insert" diff **[INFERRED from the grep output; not read line by line]**. The message text is part of issue identity, so rewording a check's message changes what counts as "the same issue".
- **Six copies of `audit()`** and three copies of `chunks()` (`workflow.ts`, `resolve.ts`, `exceptions.ts`).
- **`flow-design.ts` ↔ `extract-rules.ts` ↔ `new-template.ts`** all insert into `rules` and `template_versions` directly, with their own validation of rule shape.

### 7.3 Undocumented invariants (inferred from behaviour; none written down)

1. **A job is bound to one `rulebook_version_id` for life.** Recheck and exceptions use the job's version, not the current published one (`exceptions.ts:164`). Publishing a new rulebook doesn't change old jobs.
2. **`approved` and `edited` both mean "live"** for rules (`run-checks.ts:195`, `workflow.ts:705`); `pending` and `rejected` never run. Auto-approved extractions (`approve: true`) skip review (`extract-rules.ts:282`).
3. **Only the latest decision counts.** `latestDecision` orders by `created_at desc`; `reopenJob` *deletes* the decision (and cascades approvals), so decisions are not an append-only history. History lives in `audit_log` only.
4. **`audit_log` entries gate behaviour:** `job.rechecked` (staleness check) and `exception.dropped` / `exceptions.released` (queue contents, late-release download authorisation in `downloadLateRelease`). Deleting or truncating the log changes app behaviour.
5. **Records only change in `EDITABLE` job states** (`summary`, `resolving`, `rechecking`, `deciding`), except held records of released jobs, which `exception: true` allows (`resolve.ts:9`, `editRecord`).
6. **Issue with `record_id = null` is a file-level problem** and always blocks releasing (`jobBlocked`).
7. **`hold_record` and `block_job` rule actions are what make a record "holdable"**; `warn` and `auto_fix` never hold (`workflow.ts:416`). `partial` releases records with no holdable issue, `release_all` ignores holds (`job-logic` `releaseSet`, **[INFERRED from usage; not read in full]**).
8. **A waived `pii` issue still counts as PII** for the second-approver rule (`workflow.ts:411`), so waiving doesn't clear the safeguard.
9. **Only one draft per rulebook;** publishing retires the previous published version and its template version (`flow-design.ts:421-429`).
10. **Auto-approval's `approver_id` is `null`**, which is the only way to tell a system approval from a human one besides the `approval.auto_approved` audit row.
11. **Output column order** follows the client's original CSV headers via mapping rules, then template fields alphabetically (`workflow.ts:701`).
12. **Autonomy level is derived, not ratcheted:** recomputed from running accept/override counts at each close-out (`autonomy.ts`, `closeout.ts:119-141`). Nothing in the codebase *consumes* the level to change behaviour (`autopilot.ts` doesn't read `autonomy_stats`) **[INFERRED from grep]**; it is currently informational.

---

*Method: file tree via `git ls-files`; full reads of the schema, seed, `supabase.ts`, `acting-as.ts`, `guarded.ts`, `policy.ts`, `auto-approval-config.ts`, `autopilot.ts`, `llm.ts`, `upload-csv.ts`, `run-checks.ts`, `workflow.ts`, `engine.ts`, `types.ts`, `autonomy.ts`, `jobs/[id]/actions.ts`, route handlers; targeted greps of the rest (`resolve.ts`, `exceptions.ts`, `closeout.ts`, `flow-design.ts`, `extract-rules.ts`, `new-template.ts`, `rule-score.ts`, `metrics.ts`, page components not opened). Statements about unopened files are limited to what those greps show.*
