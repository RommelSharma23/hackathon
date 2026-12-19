import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { db, must } from '@/server/supabase';
import { createTemplateAction } from './actions';

export const dynamic = 'force-dynamic';

const EXAMPLE = `# One field per line: name, then any of: text number date required pii address max=N from=csv_column
FirstName required max=40 from=first_name
LastName required max=40 from=last_name
Addr1 required max=40 address from=addr1
City required address
PIN required max=6 address
AccountNo pii
AmountDue number required`;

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
            Set up a mail piece from scratch: its file, its fields, and the rules that start from them. It is created as a draft, and nothing can be uploaded against it until you publish.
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
            <div>
              <p className="label mb-1">Cost rates <span>(needed for a new client; for an existing client only if it has none yet)</span></p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <label className="label">Currency<input name="currency" defaultValue="INR" maxLength={3} className="field" /></label>
                <label className="label">Print per piece<input name="print" inputMode="decimal" placeholder="2.50" className="field" /></label>
                <label className="label">Postage per piece<input name="postage" inputMode="decimal" placeholder="15.00" className="field" /></label>
                <label className="label">Return mail cost<input name="return_mail" inputMode="decimal" placeholder="30.00" className="field" /></label>
                <label className="label">SLA penalty per day<input name="sla" inputMode="decimal" placeholder="50000" className="field" /></label>
              </div>
              <p className="muted mt-1 text-xs">The Decide step prices each option from these. They are assumptions about your costs, so use your real rates.</p>
            </div>
          </section>

          <section className="sheet space-y-4">
            <h2 className="h-sec">Template</h2>
            <label className="label">Template name<input name="template_name" required className="field" placeholder="Monthly statement" /></label>
            <label className="label">Template file <span>(kept with the template; the app does not read it)</span><input type="file" name="file" required className="field !py-[0.3rem]" /></label>
            <label className="label">
              Fields
              <textarea name="fields" required rows={9} defaultValue={EXAMPLE} className="field font-mono text-sm" spellCheck={false} />
            </label>
            <p className="muted text-xs">
              <strong>from=</strong> is the column name in the client&apos;s CSV. Leave it out if the column is named the same as the field. You can add, remove or change fields later on the rulebook page.
            </p>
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
                Approve a file automatically, with no person, when enough of its rows are clean. Decide and Approve are done by the system.
                Preview and Release still need a person. Off by default.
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

          <button className="btn btn-primary">Create the template</button>
        </form>
      </main>
    </>
  );
}
