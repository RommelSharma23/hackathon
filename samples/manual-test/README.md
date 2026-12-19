# Manual test: Template Configuration with a water-bill file

Everything you need is in this folder. Open each `.txt` file and copy its contents into the matching box on the form.

| File | Used in |
|---|---|
| `1-water-bill-template.csv` | Step 1, **Template CSV** |
| `2-field-settings.txt` | Step 1, **Field settings** |
| `3-transformations.txt` | Step 1, **Data transformations** |
| `4-business-rules.txt` | Step 1, **Business rules** |
| `5-water-bills-clean.csv` | Step 4: 10 rows, all should pass |
| `6-water-bills-messy.csv` | Step 5: 14 rows, 3 clean and 11 with one problem each |
| `7-water-bills-clean-batch2.csv` | Like file 5 but with different accounts. Use it to test auto-approval again: an identical file is a re-upload and is never auto-approved |

The files use the **pipe ( | )** delimiter, so they also test a delimiter other than a comma.

The app runs at http://localhost:3000. Start it with `npx pnpm@9.15.0 dev` from the repo root (add `AUTH_DISABLED=1` in front to skip sign-in).

---

## Step 1: Create the template

Go to **Template Configuration → New template** (`/flow-design/new`) and fill in:

| Box | Value |
|---|---|
| Existing client | *A new client* |
| New client name | `Manual Test Water` |
| Template name | `Water bill` |
| Template CSV | choose `1-water-bill-template.csv` |
| CSV delimiter | **Pipe ( \| )** |
| Field settings | paste `2-field-settings.txt` |
| Data transformations | paste `3-transformations.txt` |
| Business rules | paste `4-business-rules.txt` |
| Approve these rules right away | leave **unticked** |
| Start with rules built from these settings | leave **ticked** |
| Auto-approval | leave off |

Click **Create the template**.

**Expect** a green message close to this:
> Template created with 13 fields for a new client. 19 starter rules were added from the field settings. Data transformations were set on 8 columns. 5 business rules added for review.

(The 19 starter rules are 13 mappings and 6 checks.)

## Step 2: Check the rulebook page

You land on the new rulebook. Check that:

- **Fields:** 13 are listed.
  - Required: `account_no`, `customer_name` (max 40), `mobile` (max 10), `address_line1`, `city`, `pin` (max 6).
  - `amount_due` and `units_kl` are numbers. `due_date` is a date. `id_ref` is marked PII.
  - `address_line1`, `city` and `pin` are marked address.
- **Mapping rules:** open `MAP-001` (`account_no`). Its Transform JSON should list `digits_only`, then `pad_left` (8, "0"), then `prefix` ("WA").
- **Business rules:** 5 rules with codes starting `TXT-`, each marked **pending (does not run)**. Each should match its line:

| Your line | Should become |
|---|---|
| amount_due must be above 0 | `range` on amount_due, min above 0 |
| units_kl cannot be negative | `range` on units_kl, min 0 |
| pin must be exactly 6 digits | `format` on pin, a 6-digit pattern |
| mobile must be exactly 10 digits | `format` on mobile, a 10-digit pattern |
| if connection_type is COMMERCIAL then gst_no is required | `cross_field` (or a `required` rule on gst_no with a condition on connection_type) |

- **Conflict check:** says *5 rules are not approved and will not run*.

## Step 3: Approve and publish

1. For each `TXT-` rule, set **Review status** to **approved** and click **Save rule**.
2. The conflict check should no longer warn about unapproved rules.
3. Click **Publish v1**.

## Step 4: Upload the clean file

On the **Dashboard**, under **Check a new file**:
1. If asked, pick who you're acting as.
2. Choose **Manual Test Water: Water bill**.
3. Choose `5-water-bills-clean.csv` and click **Upload and check**.

**Expect** 10 rows with **no issues**. Open a few records to see the transformations at work:

| Row | In the file | After transformation |
|---|---|---|
| 2 | `  priya   sharma ` | `Priya Sharma` |
| 2 | mobile `98765-43211` | `9876543211` |
| 2 | units `1,100` | `1100` |
| 3 | `RAHUL DESHPANDE` | `Rahul Deshpande` |
| 3 | pin `411 052` | `411052` |
| 3 | connection ` Domestic ` | `DOMESTIC` |
| 5 | gst `27aapfu0939f1zv` | `27AAPFU0939F1ZV` |
| all | account `4521` | `WA00004521` |
| all | due date `10/12/2026` | `2026-12-10` |

## Step 5: Upload the messy file

Upload `6-water-bills-messy.csv` the same way.

**Expect** rows 1 to 3 to be clean, plus one problem on each of rows 4 to 14:

| Row | What's wrong in the file | Caught by | Result |
|---|---|---|---|
| 4 | name is `NULL` | No placeholder values (starter) | held |
| 5 | name is `[CUSTOMER_NAME]` | No placeholder values (starter) | held |
| 6 | amount_due is empty | Required fields filled (starter) | held |
| 7 | amount_due is `0` | amount_due must be above 0 (business rule) | held |
| 8 | units_kl is `-12` | units_kl cannot be negative (business rule) | held |
| 9 | pin is `41105` (5 digits) | pin must be exactly 6 digits (business rule) | held |
| 10 | mobile is `98765` | mobile must be exactly 10 digits (business rule) | held |
| 11 | COMMERCIAL with no gst_no | the "if … then" business rule | held |
| 12 | id_ref is a full 12-digit number | No full sensitive numbers (starter) | held, blocker |
| 13 | name is 52 characters | Length up to 40 (starter) | **warning only**: still mailed |
| 14 | city is empty | Required fields filled (starter) | held |

Notes:
- **Row 4:** the `title` step turns `NULL` into `Null` before the checks run. It's still caught, because the placeholder check ignores case.
- **Row 9:** pin is required with max 6, so only the business rule catches a pin that is too *short*.

Then carry on through the job using the milestone bar at the top: **Resolve** (fix or waive the held rows), **Decide**, **Approve**, then **Release**. Release is one page with three parts that unlock in turn: confirm the preview, release, then close out. For example, edit row 7's amount to `640.00` and click **Re-check edited records**; the row should become clean.

---

## Extra checks (the form should refuse these with a clear message)

Start a new template each time and change only one thing:

| Change | Expected message |
|---|---|
| CSV delimiter **Comma** with `1-water-bill-template.csv` | the first row has only one column … *choose pipe* |
| Field settings line `pincode required` | "pincode" is not a column in the template CSV |
| Field settings line `pin mandatory` | don't understand "mandatory" |
| Transformation line `pin: reverse` | don't know "reverse" |
| Transformation line `pin: pad_left` | pad_left needs 2 values |
| Transformation line `pin trim` (no colon) | start with the column name and a colon |
| No file and nothing pasted | Choose a template CSV file, or paste the template |
| Other character `##` | The custom delimiter must be a single character |

Two more things worth trying:
- **Paste instead of upload:** leave the file empty and paste the contents of `1-water-bill-template.csv` into **Or paste the template here**. The template should be created the same way.
- **A known gap:** change row 2's mobile in the clean file to `+91 98765 43211`. `digits_only` keeps the 91, giving 12 digits, so the row fails the 10-digit rule. Decide whether that's what you want, or whether a step to drop a leading country code is needed.

## Clean up

When you're done, delete the **Manual Test Water** client in Supabase. Everything made under it goes with it. The earlier **Claude Test Power** client can go the same way.

---

## Reading records from PDFs

**First, switch PDFs on for the template.** They are off by default.
1. Open the template under **Template Configuration** and start a draft.
2. Under **Reading from PDF**, tick **Allow PDFs for this template**. Optionally:
   - set labels, e.g. `account_no` = `Consumer A/c No.`;
   - add extra instructions;
   - pick a model.
3. Save, then **Publish**. On the Dashboard the template now shows **· PDF**.

Before that, a PDF upload for the template is refused with *"PDFs aren't turned on for …"*.

Sample PDFs are in `pdf/`. They use the same water-bill columns, with new account numbers (48xx), so they won't count as re-uploads the first time.

| File | What it is |
|---|---|
| `pdf/water-register.pdf` | **One PDF, many records:** a 10-row billing register |
| `pdf/bill-4801.pdf`, `bill-4802.pdf`, `bill-4803.pdf` | **One PDF, one record:** a single bill each, with labels like "Consumer A/c No." rather than the column names |
| `pdf/bill-4804-scan.pdf` | One bill as a tilted image with no text in it, standing in for a scan |
| `pdf/bill-4805-4806.pdf` | Two bills in one PDF, to test the warning |

1. On the Dashboard, choose the template, choose `pdf/water-register.pdf` and click **Upload and check**. You land on **Review rows read from PDF** with 10 rows. Check the values against the PDF: `612.40`, `1,020` and `13/12/2026` should be exactly as printed.
2. Go back and upload the five `bill-*.pdf` files together. Expect 6 rows: one for each single bill (the scan included), and 2 from `bill-4805-4806.pdf`, with the warning *"gave 2 records while the other PDFs gave one each"*.
   - `gst_no` is blank for domestic bills, where the bill shows a dash.
   - `bill_month` is `2026-11`, the template's format, even though the bill prints "Nov 2026 (2026-11)".
3. Change a value, tick **Remove** on a row, and click **Save changes**. Then use **Download CSV**: it holds the saved rows in the template's delimiter.
4. Click **Create job**. The job is checked like any uploaded CSV. With auto-approval on and clean rows, it goes straight to released and closed. The review page then links to the job and can't make a second one.
5. These should be refused with a clear message: a CSV and a PDF together, two CSVs, a text file renamed to `.pdf`, or the same PDF chosen twice.

Each PDF is one AI call. The `[llm]` line in the server log shows its token counts.
