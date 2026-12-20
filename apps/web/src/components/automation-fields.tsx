import {
  AUTOMATION_DEFAULT,
  FREQUENCIES,
  INCOMING_SOURCES,
  OUTGOING_DESTINATIONS,
  OUTGOING_TRIGGERS,
  type AutomationSettings,
} from '@/lib/automation-options';

/** The Automation inputs: incoming files and outgoing files. Names start with auto_in_ / auto_out_. */
export function AutomationFields({ value = AUTOMATION_DEFAULT }: { value?: AutomationSettings }) {
  const i = value.incoming;
  const o = value.outgoing;
  return (
    <>
      <h3 className="text-sm font-semibold">Incoming files</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="label">
          Source
          <select name="auto_in_source" defaultValue={i.source} className="field">
            {INCOMING_SOURCES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="label">
          Location <span>(folder or mailbox)</span>
          <input name="auto_in_location" defaultValue={i.location} maxLength={200} className="field" placeholder="sftp://files.client.com/outbound/" />
        </label>
        <label className="label">
          File name pattern
          <input name="auto_in_pattern" defaultValue={i.pattern} maxLength={200} className="field font-mono text-sm" placeholder="statement_*.csv" />
        </label>
        <label className="label">
          Check every
          <select name="auto_in_frequency" defaultValue={i.frequency} className="field">
            {FREQUENCIES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="auto_in_archive" defaultChecked={i.archive} className="mt-1" />
        <span>Move picked-up files to an archive folder, so the same file is never read twice.</span>
      </label>

      <h3 className="text-sm font-semibold">Outgoing files</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="label">
          Send when
          <select name="auto_out_trigger" defaultValue={o.trigger} className="field">
            {OUTGOING_TRIGGERS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="label">
          Destination
          <select name="auto_out_destination" defaultValue={o.destination} className="field">
            {OUTGOING_DESTINATIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="label">
          Location <span>(folder or address)</span>
          <input name="auto_out_location" defaultValue={o.location} maxLength={200} className="field" placeholder="sftp://print.vendor.com/inbound/" />
        </label>
        <label className="label">
          Output file name
          <input name="auto_out_filename" defaultValue={o.filename} maxLength={200} className="field font-mono text-sm" placeholder="{client}_{template}_{job}_{date}.csv" />
        </label>
        <label className="label">
          Notify by email <span>(optional)</span>
          <input name="auto_out_notify" defaultValue={o.notify} maxLength={200} className="field" placeholder="ops@client.com" />
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="auto_out_exceptions" defaultChecked={o.includeExceptions} className="mt-1" />
        <span>Include the exceptions report with the outgoing file.</span>
      </label>
    </>
  );
}
