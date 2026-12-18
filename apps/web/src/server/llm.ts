import 'server-only';

/**
 * One place that talks to the LLM provider. Returns null when no provider is configured or
 * the call fails, so features can fall back to a plain version instead of breaking a job.
 *
 * Callers decide what to send. Never put record values, client names or job names in a
 * prompt: send rule-level facts and counts only.
 */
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
