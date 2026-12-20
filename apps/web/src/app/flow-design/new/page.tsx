import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { AutomationFields } from '@/components/automation-fields';
import { db, must } from '@/server/supabase';
import { DELIMITER_CHOICES } from '@/server/csv-delimiter';
import { createTemplateAction } from './actions';

export const dynamic = 'force-dynamic';

const PASTE_EXAMPLE = `consumer_no;customer_name;city;pin;amount_due\nEB100000;Meera Nair;Pune;411001;1170.00`;

const RULES_EXAMPLE = `If state is MH then gst_no is required\nPIN must be exactly 6 digits\nHold the record if amount_due is empty or zero`;

const TRANSFORM_EXAMPLE = `pin: trim | pad_left 6 "0"\nmobile: digits_only\ncustomer_name: collapse_spaces | title\ndue_date: date "DD/MM/YYYY" "YYYY-MM-DD"`;

const EXAMPLE = `# One line per column that needs settings
customer_name required max=40
pin required max=6 address
id_proof pii
premium_due number required`;

export default async function NewTemplate({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const clients = must(await db().from('clients').select('id, name').order('name')) as { id: string; name: string }[];

  return (
    <>
      <AppHeader />
      <main className="page max-w-3xl space-y-6">
        <nav className="text-sm"><Link href="/flow-design" className="linkish">All rulebooks</Link></nav>
        <header>
          <h1 className="h-page">New template</h1>
          <p className="lede mt-1">
            Set up a mail piece from scratch: a sample CSV of the client&apos;s file, its delimiter, and the rules that start from them. It is created as a draft, and nothing can be uploaded against it until you publish.
          </p>
        </header>

        {sp.error && <p role="alert" className="notice error">{sp.error}</p>}

        <form action={createTemplateAction} className="space-y-8">
          <input type="hidden" name="back" value="/flow-design/new" />

          <section className="sheet space-y-4">
            <h2 className="h-sec">Client</h2>
            <label className="label">
              Existing client
              <select name="client_id" defaultValue="" className="field">
                <option value="">A new client (fill in below)</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="label">
              New client name <span>(used only when &quot;a new client&quot; is chosen)</span>
              <input name="new_client_name" className="field" placeholder="Acme Insurance" />
            </label>
          </section>

          <section className="sheet space-y-4">
            <h2 className="h-sec">Template</h2>
            <label className="label">Template name<input name="template_name" required className="field" placeholder="Monthly statement" /></label>
            <label className="label">
              Template CSV <span>(upload a sample file; its first row lists the columns the client sends)</span>
              <input type="file" name="file" accept=".csv,text/csv" className="field !py-[0.3rem]" />
            </label>
            <label className="label">
              Or paste the template here <span>(used when no file is chosen)</span>
              <textarea
                name="template_text" rows={5} spellCheck={false} className="field font-mono text-sm" placeholder={PASTE_EXAMPLE}
              />
            </label>
            <div className="flex flex-wrap items-end gap-4">
              <label className="label w-56">
                CSV delimiter
                <select name="delimiter" defaultValue="comma" className="field">
                  {DELIMITER_CHOICES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              </label>
              <label className="label w-56">
                Or another character <span>(optional)</span>
                <input name="delimiter_custom" maxLength={1} className="field" placeholder="#" />
              </label>
            </div>
            <p className="muted text-xs">
              The delimiter is how the columns in the client&apos;s files are separated. It is used to read this template CSV now, and every file uploaded for this template later.
              One field is created for each column, as optional text.
            </p>
            <label className="label">
              Field settings <span>(optional)</span>
              <textarea name="fields" rows={6} className="field font-mono text-sm" placeholder={EXAMPLE} spellCheck={false} />
            </label>
            <p className="muted text-xs">
              To mark a field as required, sensitive and so on, add one line per field: the column name, then any of <strong>required</strong>, <strong>pii</strong>, <strong>address</strong>,
              <strong> number</strong>, <strong>date</strong>, <strong>max=N</strong>. Columns you leave out stay optional text. You can change fields later on the rulebook page.
            </p>
            <label className="label">
              Data transformations <span>(optional, one column per line; they run before any check)</span>
              <textarea name="transformations" rows={5} className="field font-mono text-sm" placeholder={TRANSFORM_EXAMPLE} spellCheck={false} />
            </label>
            <p className="muted text-xs">
              Write the column, a colon, then steps separated by <strong>|</strong>, run left to right. Steps:
              <strong> trim</strong>, <strong>upper</strong>, <strong>lower</strong>, <strong>title</strong>, <strong>digits_only</strong>, <strong>collapse_spaces</strong>,
              <strong> replace &quot;-&quot; &quot;&quot;</strong>, <strong>pad_left 6 &quot;0&quot;</strong>, <strong>prefix &quot;EB&quot;</strong>, <strong>suffix &quot;-IN&quot;</strong>,
              <strong> default &quot;N/A&quot;</strong> (fills an empty value), <strong>date &quot;DD/MM/YYYY&quot; &quot;YYYY-MM-DD&quot;</strong>.
              No AI is used. A value a step can&apos;t handle is left as it was, so your checks still see it.
            </p>
            <label className="label">
              Business rules <span>(optional, written in plain English, one per line)</span>
              <textarea name="business_rules" rows={6} className="field text-sm" placeholder={RULES_EXAMPLE} spellCheck />
            </label>
            <p className="muted text-xs">
              Examples: <strong>if state is MH then gst_no is required</strong>, <strong>pin must be exactly 6 digits</strong>, <strong>amount_due must be above 0</strong>,
              <strong> hold the record if city is empty</strong>, <strong>block the whole file if consumer_no is missing</strong>. The AI turns each line into a rule and checks it against your
              fields; a line it can&apos;t turn into a rule is listed afterwards. The &quot;if&quot; part can only test whether a field equals one value.
              Needs an AI key in <code>.env</code>; the template is created either way.
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="business_rules_approve" className="mt-1" />
              <span>Approve these rules right away. Left unticked, they wait for your review on the rulebook page and do not run until approved.</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="starter_rules" defaultChecked className="mt-1" />
              <span>
                Start with rules built from these settings: one mapping per field, required fields filled, no placeholder text like NULL in required text fields, length limits, and no full card or ID numbers in sensitive fields. They are approved straight away. Edit or remove any of them afterwards.
              </span>
            </label>
          </section>

          <section className="sheet space-y-3">
            <h2 className="h-sec">Auto-approval</h2>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="auto_approve" className="mt-1" />
              <span>
                Run a file all the way through automatically, with no person, when enough of its rows are clean: the system decides, approves,
                confirms the preview, releases and closes out the job. It stops at Preview for a person if the preview finds values that would print badly. Off by default.
              </span>
            </label>
            <label className="label max-w-xs">
              Clean rows needed (%) <span>(50 to 100)</span>
              <input name="auto_approve_pct" inputMode="decimal" defaultValue="95" className="field" />
            </label>
            <p className="muted text-xs">
              Flagged rows that a rule says to hold go to the Exceptions queue. A file is never approved automatically if it has a problem that blocks the whole job,
              is a re-upload, or would mail a row with a blocker or sensitive-data issue. You can change this later on the rulebook page, in a draft.
            </p>
          </section>

          <section className="sheet space-y-3">
            <h2 className="h-sec">Reading from PDF</h2>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="pdf_enabled" className="mt-1" />
              <span>
                Allow this client&apos;s data to be uploaded as PDFs. The AI reads each PDF into the template&apos;s columns, and a person reviews the rows before a job is made.
                Each PDF is sent to the AI provider, so switch this on only where the client has agreed. Off by default.
              </span>
            </label>
            <p className="muted text-xs">
              Labels for how each column appears on the PDFs, extra instructions and the AI model can be set afterwards on the rulebook page, in a draft.
            </p>
          </section>

          <section className="sheet space-y-4">
            <h2 className="h-sec">Automation</h2>
            <p className="muted text-xs">
              Set how the client&apos;s files arrive and where the finished files are sent. You can change this later on the rulebook page, in a draft.
            </p>

            <AutomationFields />
          </section>

          <button className="btn btn-primary">Create the template</button>
        </form>
      </main>
    </>
  );
}
