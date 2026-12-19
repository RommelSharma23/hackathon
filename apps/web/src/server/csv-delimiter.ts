/** Separators a template can use, in the order the form lists them. */
export const DELIMITER_CHOICES = [
  { value: 'comma', char: ',', label: 'Comma ( , )' },
  { value: 'semicolon', char: ';', label: 'Semicolon ( ; )' },
  { value: 'tab', char: '\t', label: 'Tab' },
  { value: 'pipe', char: '|', label: 'Pipe ( | )' },
] as const;

export class DelimiterError extends Error {}

/** The separator picked on the form: one of the choices, or a single custom character that wins over it. */
export function resolveDelimiter(choice: string, custom: string): string {
  const other = custom.trim();
  if (other) {
    if ([...other].length !== 1) throw new DelimiterError('The custom delimiter must be a single character, like # or ~.');
    if (/["\r\n]/.test(other)) throw new DelimiterError('A quote mark or a line break cannot be a delimiter.');
    return other;
  }
  const hit = DELIMITER_CHOICES.find((d) => d.value === choice);
  return hit ? hit.char : ',';
}

export function describeDelimiter(ch: string): string {
  return DELIMITER_CHOICES.find((d) => d.char === ch)?.label.replace(/\s*\(.*\)/, '').toLowerCase() ?? `"${ch}"`;
}
