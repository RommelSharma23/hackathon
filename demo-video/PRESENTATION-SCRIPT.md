# MailPilot: presenter script, slide by slide

**Deck:** `Hackathon 2026 Results Submission - MailPilot.pptx` (9 slides)
**Length:** about 8½ minutes, of which the live demo is 3. See "If you need to cut" at the end.
**Speakers:** fill in a name next to each slide. Switching speakers at a section break keeps hand-offs clean.

How to read this: the **Say** text is meant to be spoken as written. *Italics* are stage directions. **Bold** words are the ones to land.

---

## Slide 1: Title (0:20)
**Speaker:** ________

**Say:**
> Hi, we're Team Illuminati: Hasintha, Nikilraj, Rommel, Suriarevanth and Thilak.
> Our challenge was *"Clean data in. Perfect mail out."*
> Our answer is **MailPilot**. It checks every client mail file before anything goes to print.

---

## Slide 2: The problem (0:55)
**Speaker:** ________

**Say:**
> Here's how a mail job runs today. A client sends a file. An operator opens it in a spreadsheet, keeps the client's spec PDF open next to it, retypes records from PDF bills, fixes rows by hand, and asks a supervisor to sign off.
>
> All of it is checked **by eye**. So a bill with a five-digit PIN, or a full ID number that should have been masked, can go straight to print.
>
> The rules live in PDFs and in people's heads, so two operators can check the same job two different ways. And when something goes wrong, nobody can show **who waived which problem, or why**.
>
> One bad batch means a reprint, wasted postage and a late campaign for the client. It can also mean personal data in the post, with no audit trail.

*Point to the example at the bottom of the slide on "five-digit PIN".*

---

## Slide 3: Our solution (0:50)
**Speaker:** ________

**Say:**
> MailPilot turns each client's rules into **automatic checks**, then walks the job through to release.
>
> You upload a CSV, or the PDF bills themselves. MailPilot checks every row against that client's versioned rulebook and gives the file a **health score**. The operator fixes or waives what's flagged, picks a release option, gets approval, and downloads a clean, audited output pack.
>
> AI does the tedious parts. It drafts rules from the client's spec or from plain English, and it reads PDF bills into rows. But **a person approves both** before anything runs.
>
> For us, success means fewer bad records reaching print, every waiver traceable, and clean jobs released without anyone waiting on them.

---

## Slide 4: How it works (0:50)
**Speaker:** ________

**Say:**
*Move left to right across the five boxes.*
> Five stages.
> **Input:** a CSV, PDFs, or files arriving through our inbox API, mapped onto the template's fields.
> **Validate:** cleanup steps like trimming and padding, then the rulebook checks and a score out of 100.
> **Process:** fix, waive with a reason, or recheck, and compare what each release option costs.
> **Review:** a supervisor approves and previews the edge-case pieces, like the longest name or the oddest address.
> **Output:** a ZIP with the clean file, an exceptions file and an audit report.
>
> A person stays in control at four gates: rules are reviewed before they're published, rows read from PDFs are reviewed, every waiver needs a reason, and a supervisor approves the release.
>
> A problem with the **whole file** blocks release. A problem with **one row** just holds that row back in an exceptions queue, so the rest of the job still goes out.

---

## Slide 5: Live demo (3:00)
**Speaker:** ________ (also fill in "[Presenter name]" on the slide)

**Say, to open:**
> Let me show you one job, start to finish.

*Switch to the browser, which should already be signed in on the Dashboard.*

| # | Do | Say |
|---|---|---|
| 1 | **Dashboard:** pick the Sample Bank template and upload the file | "This is the operator's dashboard. I pick the client's template and upload today's file." |
| 2 | **Summary** opens | "A few seconds later, a **health score of 85**. Three of twenty rows are flagged, and each one says which rule and which field." |
| 3 | **Resolve:** open a flagged row | "For each problem I can fix the value, waive it with a reason, or recheck. Every choice is recorded with my name." |
| 4 | **Exceptions → By problem** | "When several rows fail for the same reason, this view groups them, so I fix the cause once, or send the client one clear note, instead of going row by row." |
| 5 | **Decide → Approve** | "I choose how to release, with the cost of each option side by side, and a supervisor approves." |
| 6 | **Release:** show the preview grid, then click Release now | "Here's what will actually print, with no placeholders. **Seventeen go to print and three are held.**" |
| 7 | Download the output pack | "And the output pack: the clean file for the printer, the exceptions file, and the audit report." |

*Optional, if you're ahead of time (20 s):* open **Template Configuration → New template** and point at the Business rules box.
> "Setting up a client is this form. You upload a sample file, list the cleanup steps, and type rules in plain English, like *amount_due must be above 0*. The AI turns each line into a check."

**Before you present:**
- **Rehearse the upload with the exact file.** MailPilot flags a file it has already seen as a repeat. If you upload a file that was used before, the Summary will say so. You can show that on purpose ("it even catches a file sent twice") or use a fresh copy.
- **Keep a fallback ready.** If the app or the network fails, play `demo-video/out/mailpilot-demo-70s.mp4` (70 seconds, with music) and talk over it.

---

## Slide 6: Technology and AI (0:50)
**Speaker:** ________

**Say:**
> Under the hood it's deliberately simple: **one Next.js server**, **Supabase** for the database and file storage, and an **LLM**, either Claude or Gemini, chosen in configuration.
>
> The rules engine and job logic are plain TypeScript packages with their own unit tests, kept separate from the app.
>
> The AI has three jobs. It drafts rules from spec PDFs or text, and each drafted rule is checked against our rule schema before it's saved. It reads PDF bills into rows. And it writes the plain-English "why was this flagged" text.
>
> And the controls: AI-drafted rules need approval, PDF reading is off until you turn it on for a template, every action is audited, and **any personal-data problem blocks auto-approval**.

---

## Slide 7: Results and validation (0:50)
**Speaker:** ________

**Say:**
> What works today, end to end: all **six workflow steps**, from upload to close-out. **Ten check types** and twelve cleanup steps. **72 of 72** unit tests passing.
>
> We tested three scenarios.
> A 20-row file with 3 bad rows: the bad rows were flagged and held, with a health score of 85.
> A clean job with auto-approve on: 10 records went to print, and the system released and closed it with **no person involved**.
> Five PDF bills: read into rows, checked, a health score of 100, and closed.
>
> To be straight with you: these show what's **built**. We haven't measured time or error-rate savings yet. That's what a pilot is for.

*Don't skip that last line. Judges trust a team that says what it hasn't measured.*

---

## Slide 8: Business impact and next steps (0:45)
**Speaker:** ________

**Say:**
> Where the value is.
> **Time:** checks run on upload, not row by row by hand.
> **Cost:** fewer reprints and less wasted postage.
> **Quality and risk:** the same rules on every job, and every waiver and approval on record.
> **For clients:** their spec becomes a reusable, versioned rulebook.
>
> **Now**, we have CSV and PDF intake, AI rules, sign-in and full auto-approval.
> **Next** come a second approver for personal data, per-client access, and workflow tests.
> **Later**, hosting and CI, background jobs for big files, and more checks.
>
> Known limits: a 1,000-row cap, it runs locally, and there's no per-client access yet. **We're ready for a pilot.**

---

## Slide 9: Thank you and Q&A (0:15)
**Speaker:** ________

**Say:**
> That's MailPilot: clean data in, perfect mail out. We'd love your questions, about the rules engine, the AI, or auto-approval.

---

## Q&A prep: likely questions

| Question | Short answer |
|---|---|
| What if the AI drafts a wrong rule? | Drafted rules don't run. They wait as "pending" until a person approves them, and each one is checked against the rule schema first. A rulebook version can also be back-tested against past jobs before it's published. |
| How does auto-approval decide? | It's off by default and turned on per template, with a clean-rows threshold (95% by default). It stops at Preview if a merge field would print badly, personal-data problems block it, and a re-uploaded identical file is never auto-approved. |
| Where does client data go? | Files are stored in private Supabase storage buckets. The AI only sees a PDF when PDF reading is switched on for that template, which is why it's opt-in. |
| Why not just spreadsheet macros? | Macros don't give you versioned rules per client, a record of who waived what, approvals, or an exceptions queue. MailPilot is the whole workflow, not only the check. |
| What about large files? | Today the cap is 1,000 rows and checks run while you wait. Background jobs for big files are on the roadmap. |
| Which AI model? | Claude or Gemini, set in configuration. Token use is logged for every AI call, so cost can be tracked. |

---

## If you need to cut
- **For 6 minutes:** shorten the demo to steps 1, 2, 4 and 6 (about 2 minutes), and on slide 4 drop the four-gates sentence.
- **For 5 minutes:** also merge slides 7 and 8, keeping only the three test results and "ready for a pilot".
