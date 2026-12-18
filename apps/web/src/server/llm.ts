import 'server-only';

/**
 * One place that talks to the LLM provider. Returns null when no provider is configured or
 * the call fails, so features can fall back to a plain version instead of breaking a job.
 *
 * Callers decide what to send. Never put record values, client names or job names in a
 * prompt: send rule-level facts and counts only.
 */
export type LlmJsonResult = { ok: true; text: string } | { ok: false; reason: string };

/**
 * Ask Gemini to read a PDF and answer in JSON. Unlike generateText this says why it failed,
 * because a person is waiting on the result and "nothing happened" is not an answer.
 * The PDF is sent to Google, so callers must only use this where the user chose to do that.
 */
export async function generateJsonFromPdf(args: { prompt: string; pdf: Buffer; timeoutMs?: number }): Promise<LlmJsonResult> {
  const provider = (process.env.LLM_PROVIDER ?? '').toLowerCase();
  const key = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!key || !model || provider !== 'gemini') return { ok: false, reason: 'No AI provider is configured (LLM_PROVIDER, LLM_MODEL and LLM_API_KEY in .env).' };

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [
          { parts: [{ inlineData: { mimeType: 'application/pdf', data: args.pdf.toString('base64') } }, { text: args.prompt }] },
        ],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      }),
      signal: AbortSignal.timeout(args.timeoutMs ?? 120_000),
    });
    if (!res.ok) {
      const detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? '';
      return { ok: false, reason: `The AI service answered ${res.status}. ${detail}`.trim().slice(0, 240) };
    }
    const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
    return text ? { ok: true, text } : { ok: false, reason: 'The AI returned an empty answer.' };
  } catch (e) {
    return { ok: false, reason: e instanceof Error && e.name === 'TimeoutError' ? 'The AI took too long to read the PDF.' : 'Could not reach the AI service.' };
  }
}

export async function generateText(prompt: string, opts: { timeoutMs?: number } = {}): Promise<string | null> {
  const provider = (process.env.LLM_PROVIDER ?? '').toLowerCase();
  const key = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!key || !model || provider !== 'gemini') return null;

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      // The key goes in a header, never in the URL, so it can't end up in logs.
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
    return text || null;
  } catch {
    return null;
  }
}
