import type { TransformStep } from '@mailqa/rules-engine';

export class TransformLineError extends Error {}

const MAX_STEPS_PER_COLUMN = 12;

/** Split on `|` outside double quotes. */
function splitSteps(s: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let inQ = false;
  for (const ch of s) {
    if (ch === '"') inQ = !inQ;
    if (ch === '|' && !inQ) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Words and "quoted values", the latter keeping spaces and allowing an empty string. */
function words(s: string): string[] {
  return [...s.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? '');
}

const NO_ARGS = ['trim', 'upper', 'lower', 'title', 'digits_only', 'collapse_spaces'] as const;
const HINTS: Record<string, string> = {
  replace: 'replace "-" ""',
  pad_left: 'pad_left 6 "0"',
  prefix: 'prefix "EB"',
  suffix: 'suffix "-IN"',
  default: 'default "N/A"',
  date: 'date "DD/MM/YYYY" "YYYY-MM-DD"',
};

function parseStep(raw: string, at: string): TransformStep {
  const [op = '', ...args] = words(raw);
  const name = op.toLowerCase();
  if ((NO_ARGS as readonly string[]).includes(name)) {
    if (args.length) throw new TransformLineError(`${at}: ${name} takes no values.`);
    return { op: name } as TransformStep;
  }
  const need = (n: number) => {
    if (args.length !== n) throw new TransformLineError(`${at}: ${name} needs ${n} value${n === 1 ? '' : 's'}, like ${HINTS[name]}.`);
  };
  switch (name) {
    case 'replace':
      need(2);
      if (args[0] === '') throw new TransformLineError(`${at}: replace needs the text to look for, like ${HINTS.replace}.`);
      return { op: 'replace', from: args[0]!, to: args[1]! };
    case 'pad_left': {
      need(2);
      const length = Number(args[0]);
      if (!Number.isInteger(length) || length < 1 || length > 60) throw new TransformLineError(`${at}: pad_left's length must be a whole number from 1 to 60.`);
      if ([...args[1]!].length !== 1) throw new TransformLineError(`${at}: pad_left's padding must be one character, like ${HINTS.pad_left}.`);
      return { op: 'pad_left', length, char: args[1]! };
    }
    case 'prefix':
    case 'suffix':
    case 'default':
      need(1);
      return { op: name, value: args[0]! } as TransformStep;
    case 'date': {
      need(2);
      for (const f of args) if (!/YYYY|YY|MM|DD/.test(f)) throw new TransformLineError(`${at}: "${f}" is not a date layout. Use YYYY, MM and DD, like ${HINTS.date}.`);
      return { op: 'date', from: args[0]!, to: args[1]! };
    }
    default:
      throw new TransformLineError(`${at}: don't know "${op}". Use trim, upper, lower, title, digits_only, collapse_spaces, replace, pad_left, prefix, suffix, default or date.`);
  }
}

/**
 * Lines like `pin: trim | pad_left 6 "0"`. The text before the colon names a column (or field) of the template;
 * the steps run left to right on each value as it is mapped. Returns the steps per column, keyed by the name given.
 */
export function parseTransformLines(text: string, knownColumns: { field: string; column: string }[]): Map<string, TransformStep[]> {
  const out = new Map<string, TransformStep[]>();
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const at = `Data transformation, line ${idx + 1}`;
    const colon = line.indexOf(':');
    if (colon < 1) throw new TransformLineError(`${at}: start with the column name and a colon, like  pin: trim | pad_left 6 "0".`);
    const name = line.slice(0, colon).trim();
    const hit = knownColumns.find((k) => k.column.toLowerCase() === name.toLowerCase() || k.field.toLowerCase() === name.toLowerCase());
    if (!hit) throw new TransformLineError(`${at}: "${name}" is not a column in the template CSV. Its columns are: ${knownColumns.map((k) => k.column).join(', ')}.`);
    const steps = splitSteps(line.slice(colon + 1)).map((s) => parseStep(s, at));
    if (steps.length === 0) throw new TransformLineError(`${at}: add at least one step after the colon.`);
    const all = [...(out.get(hit.field) ?? []), ...steps];
    if (all.length > MAX_STEPS_PER_COLUMN) throw new TransformLineError(`${at}: a column can have up to ${MAX_STEPS_PER_COLUMN} steps.`);
    out.set(hit.field, all);
  });
  return out;
}
