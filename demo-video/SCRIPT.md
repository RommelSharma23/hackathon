# MailPilot: 70-second demo video script

**Runtime:** 70 seconds (the 60-second structure plus a 10-second Template Configuration beat)
**Voiceover:** 142 words, about 66 seconds at 130 WPM, with pauses carried by the UI animations
**Format:** 1920×1080, 60fps (Remotion project in this folder)
**Story:** An operator at a print-and-mail shop gets a messy client file and needs it at the printer today without sending one bad letter.

> **URL placeholder:** `mailpilot.app` is not a real domain yet. Swap it in the CTA row and in `voiceover.txt` before recording.

| Time | Scene / Visual Action | On-Screen Text (max 5 words) | Voiceover |
|---|---|---|---|
| **0–6s**<br>Hook | Grid of CSV rows filling in. Three rows flash red (blank PIN, blank name). Cut to a stack of printed envelopes with the same three marked. | Bad data prints. | A client sends a file. Three rows have no PIN code. Nobody notices until it prints. |
| **6–14s**<br>Reveal | The logo resolves. The Dashboard (`dashboard.png`) rises in 3D behind it. | Meet MailPilot. | MailPilot checks every client file against that client's own rules before anything prints. |
| **14–24s**<br>Beat 0: Template Configuration | **Template Configuration → New template** (`flow-design.png`). The cursor picks a sample CSV, the Data transformations box fills in, and a plain-English line ("amount_due must be above 0") types into Business rules. A badge shows "5 business rules added". | Set up rules once. | Set up each template once. Upload a sample CSV, add data transformations, and type business rules in plain English. MailPilot turns them into checks. |
| **24–34s**<br>Beat 1: Check | **Dashboard** upload box. A CSV drops in (a quick flash of a PDF going in too: `evidence-pdf-job.png`). Cut to **Summary** (`summary.png`), where the health score counts up to 85. Badges: "3 of 20 rows flagged" and "Repeat file caught". | Know in seconds. | Then upload the day's file, CSV or PDF. In seconds you get a health score: three of twenty rows flagged, and a repeat file caught. |
| **34–44s**<br>Beat 2: Fix | **Exceptions** (`exceptions-job.png`). The cursor clicks **By problem** (`exceptions-problem.png`). Three held records collapse into one cause card, with the recommended action highlighted. | Fix the cause once. | Exceptions groups problems by cause, so you fix the source once instead of row by row, or send the client one clear note. |
| **44–55s**<br>Beat 3: Release | **Release** page with the preview grid (`preview.png`). Green ring on "No placeholders". The cursor clicks Release (`release.png`) and a "17 to print, 3 held" badge appears. Quick cut to `evidence-auto-approve.png`. | 17 print. 3 held. | Preview the real pieces, release seventeen to print, and hold three. With auto-approval on, clean files go straight through. |
| **55–62s**<br>Payoff | Dark Impact scene: metric tiles count up (first-time-right rate, held records, jobs closed) over `dashboard-full.png`. | Every release, signed off. | No bad letters, no double mailings, and an audit trail for every job. |
| **62–70s**<br>CTA | The Outro logo lands. The tagline types out, then the URL fades in underneath. Hold for 2 seconds. | mailpilot.app | MailPilot. Check it before it prints. mailpilot dot app. |

## Feature names used (all match the UI)

- **Template Configuration → New template**: Template CSV, Data transformations, Business rules (the AI converts plain English into rules)
- **Dashboard**: upload box, PDF extraction (the AI reads PDFs into the template's columns, then a person reviews them)
- **Summary**: health score, duplicate-file detection
- **Exceptions → By problem**: grouped by rule and field, recommended action, bulk fix, bulk waive, note for the client
- **Release**: preview pieces, release and hold, output pack (clean CSV, exceptions CSV, audit report)
- **Auto-approval**: per template; confirms the preview, releases and closes clean jobs, and stops at Preview on merge-field problems

## Assets

All the screenshots are in `public/assets/`. Template Configuration only has `flow-design.png`. To show the typing for Beat 0, capture a fresh shot of `/flow-design/new` filled in with the `samples/manual-test` water-bill files (`scripts/capture.mjs`).
