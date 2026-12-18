import { ALL_CHECK_TYPES } from '@mailqa/rules-engine';
import type { RuleDbRow } from '@/server/flow-design';
import { saveRuleAction } from './actions';

const input = 'w-full rounded border px-2 py-1 text-sm';
const json = (v: unknown) => (v === null || v === undefined || (typeof v === 'object' && Object.keys(v as object).length === 0 && !Array.isArray(v)) ? '' : JSON.stringify(v));

/** One form for both rule kinds; the labels say which inputs apply to which kind. */
export function RuleForm(props: { rulebookId: string; versionId: string; back: string; rule?: RuleDbRow }) {
  const r = props.rule;
  return (
    <form action={saveRuleAction} className="grid gap-3 text-xs text-slate-600 sm:grid-cols-2">
      <input type="hidden" name="rulebook_id" value={props.rulebookId} />
      <input type="hidden" name="version_id" value={props.versionId} />
      <input type="hidden" name="rule_id" value={r?.id ?? ''} />
      <input type="hidden" name="back" value={props.back} />

      <label>Rule code<input name="rule_code" defaultValue={r?.rule_code} required placeholder="VAL-004" className={input} /></label>
      <label>Name<input name="name" defaultValue={r?.name} required className={input} /></label>
      <label>Kind
        <select name="kind" defaultValue={r?.kind ?? 'validation'} className={input}>
          <option value="validation">validation</option>
          <option value="mapping">mapping</option>
        </select>
      </label>
      <label>Review status
        <select name="review_status" defaultValue={r?.review_status ?? 'approved'} className={input}>
          <option value="pending">pending (does not run)</option>
          <option value="approved">approved</option>
          <option value="edited">edited (runs)</option>
          <option value="rejected">rejected (does not run)</option>
        </select>
      </label>

      <fieldset className="space-y-2 rounded border p-2 sm:col-span-2">
        <legend className="px-1 font-medium">Mapping rules only</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>CSV column<input name="source_column" defaultValue={r?.source_column ?? ''} className={input} /></label>
          <label>Template field<input name="target_field" defaultValue={r?.target_field ?? ''} className={input} /></label>
          <label>Transform (JSON)<input name="transform" defaultValue={json(r?.transform)} placeholder='{"trim":true,"case":"title"}' className={`${input} font-mono`} /></label>
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2 sm:col-span-2">
        <legend className="px-1 font-medium">Validation rules only</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label>Check type
            <select name="check_type" defaultValue={r?.check_type ?? 'required'} className={input}>
              {ALL_CHECK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label>Fields (comma separated)<input name="fields" defaultValue={r?.fields.join(', ') ?? ''} placeholder="FirstName, LastName" className={input} /></label>
          <label>Severity
            <select name="severity" defaultValue={r?.severity ?? 'warning'} className={input}>
              <option>blocker</option><option>warning</option><option>info</option>
            </select>
          </label>
          <label>Action
            <select name="action" defaultValue={r?.action ?? 'warn'} className={input}>
              <option>block_job</option><option>hold_record</option><option>warn</option><option>auto_fix</option>
            </select>
          </label>
        </div>
        <label className="block">Params (JSON)
          <textarea name="params" rows={3} defaultValue={r ? JSON.stringify(r.params ?? {}) : '{}'} className={`${input} font-mono`} />
        </label>
        <label className="block">Only apply when (JSON, optional)
          <input name="condition" defaultValue={json(r?.condition)} placeholder='{"field":"Country","eq":"IN"}' className={`${input} font-mono`} />
        </label>
      </fieldset>

      <label className="sm:col-span-2">Why flagged (shown to operators)<input name="message" defaultValue={r?.message ?? ''} className={input} /></label>

      <fieldset className="grid gap-2 rounded border p-2 sm:col-span-2 sm:grid-cols-3">
        <legend className="px-1 font-medium">Source in the client's spec</legend>
        <label>Page<input name="source_page" defaultValue={r?.source_page ?? ''} className={input} /></label>
        <label>Clause / section<input name="source_ref" defaultValue={r?.source_ref ?? ''} className={input} /></label>
        <label>Quote<input name="source_quote" defaultValue={r?.source_quote ?? ''} className={input} /></label>
      </fieldset>

      <div className="sm:col-span-2">
        <button className="rounded bg-slate-800 px-3 py-1.5 text-sm text-white">{r ? 'Save rule' : 'Add rule'}</button>
      </div>
    </form>
  );
}
