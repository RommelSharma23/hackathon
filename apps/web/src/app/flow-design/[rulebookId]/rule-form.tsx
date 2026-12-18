import { ALL_CHECK_TYPES } from '@mailqa/rules-engine';
import type { RuleDbRow } from '@/server/flow-design';
import { saveRuleAction } from './actions';

const json = (v: unknown) => (v === null || v === undefined || (typeof v === 'object' && Object.keys(v as object).length === 0 && !Array.isArray(v)) ? '' : JSON.stringify(v));
const group = 'space-y-2 rounded-md border border-[var(--rule)] p-3 sm:col-span-2';

/** One form for both rule kinds; the labels say which inputs apply to which kind. */
export function RuleForm(props: { rulebookId: string; versionId: string; back: string; rule?: RuleDbRow }) {
  const r = props.rule;
  return (
    <form action={saveRuleAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="rulebook_id" value={props.rulebookId} />
      <input type="hidden" name="version_id" value={props.versionId} />
      <input type="hidden" name="rule_id" value={r?.id ?? ''} />
      <input type="hidden" name="back" value={props.back} />

      <label className="label">Rule code<input name="rule_code" defaultValue={r?.rule_code} required placeholder="VAL-004" className="field" /></label>
      <label className="label">Name<input name="name" defaultValue={r?.name} required className="field" /></label>
      <label className="label">Kind
        <select name="kind" defaultValue={r?.kind ?? 'validation'} className="field">
          <option value="validation">validation</option>
          <option value="mapping">mapping</option>
        </select>
      </label>
      <label className="label">Review status
        <select name="review_status" defaultValue={r?.review_status ?? 'approved'} className="field">
          <option value="pending">pending (does not run)</option>
          <option value="approved">approved</option>
          <option value="edited">edited (runs)</option>
          <option value="rejected">rejected (does not run)</option>
        </select>
      </label>

      <fieldset className={group}>
        <legend className="px-1 text-sm font-semibold">Mapping rules only</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="label">CSV column<input name="source_column" defaultValue={r?.source_column ?? ''} className="field" /></label>
          <label className="label">Template field<input name="target_field" defaultValue={r?.target_field ?? ''} className="field" /></label>
          <label className="label">Transform (JSON)<input name="transform" defaultValue={json(r?.transform)} placeholder='{"trim":true,"case":"title"}' className="field" /></label>
        </div>
      </fieldset>

      <fieldset className={group}>
        <legend className="px-1 text-sm font-semibold">Validation rules only</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="label">Check type
            <select name="check_type" defaultValue={r?.check_type ?? 'required'} className="field">
              {ALL_CHECK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="label">Fields (comma separated)<input name="fields" defaultValue={r?.fields.join(', ') ?? ''} placeholder="FirstName, LastName" className="field" /></label>
          <label className="label">Severity
            <select name="severity" defaultValue={r?.severity ?? 'warning'} className="field">
              <option>blocker</option><option>warning</option><option>info</option>
            </select>
          </label>
          <label className="label">Action
            <select name="action" defaultValue={r?.action ?? 'warn'} className="field">
              <option>block_job</option><option>hold_record</option><option>warn</option><option>auto_fix</option>
            </select>
          </label>
        </div>
        <label className="label">Params (JSON)
          <textarea name="params" rows={3} defaultValue={r ? JSON.stringify(r.params ?? {}) : '{}'} className="field" />
        </label>
        <label className="label">Only apply when (JSON, optional)
          <input name="condition" defaultValue={json(r?.condition)} placeholder='{"field":"Country","eq":"IN"}' className="field" />
        </label>
      </fieldset>

      <label className="label sm:col-span-2">Why flagged (shown to operators)<input name="message" defaultValue={r?.message ?? ''} className="field" /></label>

      <fieldset className="grid gap-3 rounded-md border border-[var(--rule)] p-3 sm:col-span-2 sm:grid-cols-3">
        <legend className="px-1 text-sm font-semibold">Source in the client&apos;s spec</legend>
        <label className="label">Page<input name="source_page" defaultValue={r?.source_page ?? ''} className="field" /></label>
        <label className="label">Clause or section<input name="source_ref" defaultValue={r?.source_ref ?? ''} className="field" /></label>
        <label className="label">Quote<input name="source_quote" defaultValue={r?.source_quote ?? ''} className="field" /></label>
      </fieldset>

      <div className="sm:col-span-2">
        <button className="btn btn-dark">{r ? 'Save rule' : 'Add rule'}</button>
      </div>
    </form>
  );
}
