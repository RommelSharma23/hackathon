import 'server-only';
import { generateText } from './llm';
import { db } from './supabase';
import { UserError } from './upload-csv';

/**
 * Plain-English wording for a rule, written once and reused for every issue the rule raises.
 * Kept in memory: it is cheap to rebuild, so a restart only costs one more AI call per rule.
 */
const cache: Map<string, string> = ((globalThis as { __ruleExplanations?: Map<string, string> }).__ruleExplanations ??= new Map());

export const cachedExplanation = (ruleId: string) => cache.get(ruleId) ?? null;

interface RuleFacts {
  name: string;
  check_type: string | null;
  severity: string;
  action: string;
  message: string | null;
  fields: string[];
  source_quote: string | null;
}

export async function explainRule(ruleId: string): Promise<string> {
  const hit = cache.get(ruleId);
  if (hit) return hit;

  const rule = (
    await db().from('rules').select('name, check_type, severity, action, message, fields, source_quote').eq('id', ruleId).maybeSingle()
  ).data as RuleFacts | null;
  if (!rule) throw new UserError('That rule no longer exists.');

  // Rule-level facts only. No record values, no issue text (it quotes the value), no client or job names.
  const prompt = `You help print-room operators understand why a mail-merge data check flagged a record. The records are for letters that are printed and posted. A field called PIN is a postal code.
Explain the check below in 2 or 3 short plain sentences for someone who is not technical: what is wrong with a flagged record, what could go wrong with the printed or posted letter, and the usual fix.
Strict rules: use only what is stated below plus the plain fact that a bad value can cause a wrong, undeliverable or embarrassing letter. Do not mention barcodes, logins, online accounts, customer service, systems or anything else that is not stated below. Do not repeat the rule name. If the details below are thin, say less rather than guess.

Check: ${rule.name}
Kind of check: ${rule.check_type ?? 'unknown'}
Fields it looks at: ${rule.fields.join(', ') || 'not specified'}
Severity: ${rule.severity}; what happens to a flagged record: ${rule.action === 'hold_record' ? 'it is held back from printing' : rule.action === 'block_job' ? 'the whole file is stopped' : 'a warning only'}
Rule's own explanation: ${rule.message ?? 'none'}
${rule.source_quote ? `The client's specification says: "${rule.source_quote}"` : ''}`;

  const text = await generateText(prompt, { timeoutMs: 30_000 });
  if (!text) throw new UserError('The AI could not explain this right now. Try again in a moment.');
  const clean = text.replace(/\s+/g, ' ').slice(0, 600);
  cache.set(ruleId, clean);
  return clean;
}
