import { z } from 'zod';
import type { CheckContext, CheckType, Finding, RecordData } from './types';

interface RunArgs<P> {
  fields: string[];
  params: P;
  record: RecordData;
  ctx: CheckContext;
}

export interface Check {
  schema: z.ZodTypeAny;
  run: (args: RunArgs<unknown>) => Finding[];
}

function defineCheck<S extends z.ZodTypeAny>(
  schema: S,
  run: (args: RunArgs<z.infer<S>>) => Finding[],
): Check {
  return { schema, run: run as Check['run'] };
}

const text = (r: RecordData, f: string) => String(r[f] ?? '');
const isBlank = (s: string) => s.trim() === '';

function luhn(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

const num = (s: string) => (isBlank(s) ? NaN : Number(s.replace(/,/g, '')));

const required = defineCheck(z.object({}).passthrough(), ({ fields, record }) =>
  fields
    .filter((f) => isBlank(text(record, f)))
    .map((f) => ({ field: f, message: `${f} is required but empty.` })),
);

/** "[*]" in `blocked` matches any [BRACKETED] merge placeholder. */
const notPlaceholder = defineCheck(
  z.object({ blocked: z.array(z.string()).min(1), trim: z.boolean().default(true) }),
  ({ fields, params, record }) => {
    const out: Finding[] = [];
    for (const f of fields) {
      const raw = text(record, f);
      const v = params.trim ? raw.trim() : raw;
      if (isBlank(v)) continue; // blanks are the `required` check's job
      const hit = params.blocked.find((b) =>
        b === '[*]' ? /\[[^\]]+\]/.test(v) : v.toLowerCase() === b.toLowerCase(),
      );
      if (hit !== undefined) out.push({ field: f, message: `${f} holds a placeholder value ("${v}").` });
    }
    return out;
  },
);

const format = defineCheck(z.object({ regex: z.string() }), ({ fields, params, record }) => {
  const re = new RegExp(params.regex);
  return fields
    .filter((f) => !isBlank(text(record, f)) && !re.test(text(record, f)))
    .map((f) => ({ field: f, message: `${f} "${text(record, f)}" does not match the required format.` }));
});

const length = defineCheck(
  z.object({ min: z.number().int().optional(), max: z.number().int().optional() }),
  ({ fields, params, record }) => {
    const out: Finding[] = [];
    for (const f of fields) {
      const len = text(record, f).length;
      if (params.min !== undefined && len < params.min)
        out.push({ field: f, message: `${f} is ${len} characters; minimum is ${params.min}.` });
      if (params.max !== undefined && len > params.max)
        out.push({ field: f, message: `${f} is ${len} characters; maximum is ${params.max}.` });
    }
    return out;
  },
);

const allowedValues = defineCheck(
  z.object({ values: z.array(z.string()).min(1), case_insensitive: z.boolean().default(false) }),
  ({ fields, params, record }) => {
    const norm = (s: string) => (params.case_insensitive ? s.toLowerCase() : s);
    const allowed = new Set(params.values.map(norm));
    return fields
      .filter((f) => !isBlank(text(record, f)) && !allowed.has(norm(text(record, f))))
      .map((f) => ({ field: f, message: `${f} "${text(record, f)}" is not an allowed value.` }));
  },
);

const range = defineCheck(
  z.object({ min: z.number().optional(), max: z.number().optional() }),
  ({ fields, params, record }) => {
    const out: Finding[] = [];
    for (const f of fields) {
      const raw = text(record, f);
      if (isBlank(raw)) continue;
      const n = num(raw);
      if (Number.isNaN(n)) out.push({ field: f, message: `${f} "${raw}" is not a number.` });
      else if (params.min !== undefined && n < params.min)
        out.push({ field: f, message: `${f} ${n} is below the minimum ${params.min}.` });
      else if (params.max !== undefined && n > params.max)
        out.push({ field: f, message: `${f} ${n} is above the maximum ${params.max}.` });
    }
    return out;
  },
);

const crossField = defineCheck(
  z.object({
    if: z.object({ field: z.string(), eq: z.string() }),
    then: z.object({ field: z.string(), required: z.literal(true) }),
  }),
  ({ params, record }) =>
    text(record, params.if.field) === params.if.eq && isBlank(text(record, params.then.field))
      ? [
          {
            field: params.then.field,
            message: `${params.then.field} is required when ${params.if.field} is ${params.if.eq}.`,
          },
        ]
      : [],
);

const sumCheck = defineCheck(
  z.object({ total: z.string(), parts: z.array(z.string()).min(1), tolerance: z.number().default(0.01) }),
  ({ params, record }) => {
    const total = num(text(record, params.total));
    const parts = params.parts.map((p) => num(text(record, p)));
    if (Number.isNaN(total) || parts.some(Number.isNaN))
      return [{ field: params.total, message: `Cannot check ${params.total}: a total or line item is not a number.` }];
    const sum = parts.reduce((a, b) => a + b, 0);
    return Math.abs(sum - total) > params.tolerance
      ? [{ field: params.total, message: `${params.total} is ${total} but line items add up to ${sum.toFixed(2)}.` }]
      : [];
  },
);

const piiPatterns = {
  aadhaar: (v: string) => /(?<!\d)[2-9]\d{3}\s?\d{4}\s?\d{4}(?!\d)/.test(v),
  pan: (v: string) => /\b[A-Z]{5}\d{4}[A-Z]\b/.test(v),
  ssn: (v: string) => /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/.test(v),
  card: (v: string) =>
    (v.match(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g) ?? []).some((m) => luhn(m.replace(/\D/g, ''))),
} as const;

const pii = defineCheck(
  z.object({
    patterns: z.array(z.enum(['aadhaar', 'pan', 'ssn', 'card'])).min(1),
    allowed_masked: z.boolean().default(true),
  }),
  ({ fields, params, record }) => {
    const out: Finding[] = [];
    for (const f of fields) {
      const v = text(record, f);
      if (isBlank(v) || (params.allowed_masked && /[*xX•]{3,}/.test(v))) continue;
      const hit = params.patterns.find((p) => piiPatterns[p](v));
      if (hit) out.push({ field: f, message: `${f} contains what looks like a full ${hit.toUpperCase()} number.` });
    }
    return out;
  },
);

const address = defineCheck(
  z.object({
    lines: z.array(z.string()).min(1),
    required: z.array(z.string()).default([]),
    pin_field: z.string().default('PIN'),
    state_field: z.string().default('State'),
    pin_regex: z.string().optional(),
    pin_matches_state: z.string().optional(),
    max_line_length: z.number().int().optional(),
    normalise: z.record(z.string(), z.string()).default({}),
  }),
  ({ params, record, ctx }) => {
    const out: Finding[] = [];
    for (const f of params.required)
      if (isBlank(text(record, f))) out.push({ field: f, message: `Address line ${f} is missing.` });

    const pin = text(record, params.pin_field).trim();
    if (params.pin_regex && !isBlank(pin) && !new RegExp(params.pin_regex).test(pin))
      out.push({ field: params.pin_field, message: `PIN "${pin}" is not a valid PIN code.` });

    if (params.pin_matches_state && !isBlank(pin)) {
      const expected = ctx.referenceLists[params.pin_matches_state]?.[pin];
      const state = text(record, params.state_field).trim().toUpperCase();
      if (expected && state !== expected.toUpperCase())
        out.push({
          field: params.state_field,
          message: `PIN ${pin} belongs to ${expected}, but State is "${state || 'blank'}".`,
          suggestedFix: { [params.state_field]: expected },
        });
    }

    for (const f of params.lines) {
      const v = text(record, f);
      if (params.max_line_length !== undefined && v.length > params.max_line_length)
        out.push({ field: f, message: `${f} is ${v.length} characters; maximum is ${params.max_line_length}.` });
      let fixed = v;
      for (const [abbr, full] of Object.entries(params.normalise))
        fixed = fixed.replace(new RegExp(`\\b${abbr}\\b\\.?`, 'g'), full);
      if (fixed !== v)
        out.push({ field: f, message: `${f} uses an abbreviation the rulebook standardises.`, suggestedFix: { [f]: fixed } });
    }
    return out;
  },
);

/** Check types in the schema enum that aren't implemented yet are simply absent. */
export const checks: Partial<Record<CheckType, Check>> = {
  required,
  not_placeholder: notPlaceholder,
  format,
  length,
  allowed_values: allowedValues,
  range,
  cross_field: crossField,
  sum_check: sumCheck,
  pii,
  address,
};
