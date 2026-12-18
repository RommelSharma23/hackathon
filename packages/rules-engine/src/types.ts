export type Severity = 'blocker' | 'warning' | 'info';
export type RuleAction = 'block_job' | 'hold_record' | 'warn' | 'auto_fix';

export type CheckType =
  | 'required' | 'not_placeholder' | 'format' | 'length' | 'data_type'
  | 'allowed_values' | 'range' | 'date' | 'cross_field' | 'sum_check'
  | 'unique' | 'lookup' | 'address' | 'pii' | 'trailer_total' | 'template_match';

export const ALL_CHECK_TYPES: CheckType[] = [
  'required', 'not_placeholder', 'format', 'length', 'data_type',
  'allowed_values', 'range', 'date', 'cross_field', 'sum_check',
  'unique', 'lookup', 'address', 'pii', 'trailer_total', 'template_match',
];

/** Field values of one record, keyed by template field name. */
export type RecordData = Record<string, string | null | undefined>;

export interface Condition {
  field: string;
  eq?: string;
  neq?: string;
  in?: string[];
}

export interface MappingRule {
  ruleCode: string;
  sourceColumn: string;
  targetField: string;
  transform?: { trim?: boolean; case?: 'upper' | 'lower' | 'title' } | null;
}

export interface ValidationRule {
  id: string;
  ruleCode: string;
  name: string;
  fields: string[];
  checkType: CheckType;
  params: unknown;
  condition?: Condition | null;
  severity: Severity;
  action: RuleAction;
  message?: string | null;
}

export interface CheckContext {
  /** reference_lists by name, e.g. { pin_to_state: { "110001": "DL" } } */
  referenceLists: Record<string, Record<string, string>>;
}

/** What a single check reports for one record, before rule metadata is added. */
export interface Finding {
  field: string | null;
  message: string;
  /** field -> corrected value, shown as an option in Resolve */
  suggestedFix?: Record<string, string>;
}

export interface Issue extends Finding {
  rowNumber: number;
  ruleId: string;
  ruleCode: string;
  severity: Severity;
  action: RuleAction;
  /** The rule's own explanation, for "Why flagged?" */
  ruleMessage: string | null;
}
