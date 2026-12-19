import 'server-only';
import Anthropic from '@anthropic-ai/sdk';

/**
 * One place that talks to the LLM provider. Set in .env:
 *   LLM_PROVIDER      = anthropic | gemini   (which one is used)
 *   ANTHROPIC_API_KEY = Claude key           ANTHROPIC_MODEL = optional, default below
 *   GEMINI_API_KEY    = Gemini key           GEMINI_MODEL    = optional, default below
 * Both keys can be present; only the selected provider is called. The older single
 * LLM_API_KEY / LLM_MODEL still work as a fallback for whichever provider is selected.
 *
 * generateText returns null when no provider is configured or the call fails, so features can
 * fall back to a plain version instead of breaking a job. The JSON helpers say why they failed,
 * because a person is waiting on the result and "nothing happened" is not an answer.
 *
 * Callers decide what to send. Never put record values, client names or job names in a
 * prompt: send rule-level facts and counts only. One exception: PDF extraction (extract-pdf.ts)
 * sends a client's PDF so the AI can read the records out of it. It runs only when a person
 * uploads a PDF, and the upload box says the PDF goes to the AI provider.
 */
export type LlmJsonResult = { ok: true; text: string } | { ok: false; reason: string };

type Part = { kind: 'pdf'; base64: string } | { kind: 'text'; text: string };

interface AskOptions {
  /** Ask for a JSON answer. */
  json: boolean;
  timeoutMs: number;
  timeoutReason: string;
  /** Upper bound on the answer. It also caps what one call can cost. */
  maxTokens: number;
  /** What to say when the answer hits maxTokens. */
  cutOffReason?: string;
  /** A Claude model to use instead of the configured one. Ignored unless the provider is anthropic. */
  model?: string;
}

const DEFAULT_MODEL = { anthropic: 'claude-haiku-5-5', gemini: 'gemini-3.5-flash-lite' } as const;

interface LlmConfig {
  provider: 'anthropic' | 'gemini';
  key: string;
  model: string;
}

/** The selected provider with its own key and model, or why there is none. */
function readConfig(): { ok: true; config: LlmConfig } | { ok: false; reason: string } {
  const env = process.env;
  const provider = (env.LLM_PROVIDER ?? '').trim().toLowerCase();
  if (provider !== 'anthropic' && provider !== 'gemini')
    return { ok: false, reason: 'No AI provider is selected. Set LLM_PROVIDER to anthropic or gemini in .env.' };
  const keyName = provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'GEMINI_API_KEY';
  const key = (env[keyName] || env.LLM_API_KEY || '').trim();
  if (!key) return { ok: false, reason: `LLM_PROVIDER is ${provider}, but ${keyName} is not set in .env.` };
  const model = (env[provider === 'anthropic' ? 'ANTHROPIC_MODEL' : 'GEMINI_MODEL'] || env.LLM_MODEL || DEFAULT_MODEL[provider]).trim();
  return { ok: true, config: { provider, key, model } };
}

/** True when the selected provider has a key. Pages use it to show or hide AI features. */
export const llmConfigured = () => readConfig().ok;

/**
 * Ask the model to read a PDF and answer in JSON.
 * The PDF is sent to the provider, so callers must only use this where the user chose to do that.
 */
export async function generateJsonFromPdf(args: { prompt: string; pdf: Buffer; timeoutMs?: number; maxTokens?: number; cutOffReason?: string; model?: string }): Promise<LlmJsonResult> {
  return ask([{ kind: 'pdf', base64: args.pdf.toString('base64') }, { kind: 'text', text: args.prompt }], {
    json: true, timeoutMs: args.timeoutMs ?? 120_000, timeoutReason: 'The AI took too long to read the PDF.', maxTokens: args.maxTokens ?? 12_000, cutOffReason: args.cutOffReason, model: args.model,
  });
}

/** Ask a text-only question and answer in JSON. Says why it failed, like the PDF version. */
export async function generateJson(prompt: string, opts: { timeoutMs?: number } = {}): Promise<LlmJsonResult> {
  return ask([{ kind: 'text', text: prompt }], {
    json: true, timeoutMs: opts.timeoutMs ?? 60_000, timeoutReason: 'The AI took too long to answer.', maxTokens: 6_000,
  });
}

export async function generateText(prompt: string, opts: { timeoutMs?: number } = {}): Promise<string | null> {
  const r = await ask([{ kind: 'text', text: prompt }], {
    json: false, timeoutMs: opts.timeoutMs ?? 45_000, timeoutReason: 'The AI took too long to answer.', maxTokens: 2_000,
  });
  return r.ok ? r.text || null : null;
}

async function ask(parts: Part[], o: AskOptions): Promise<LlmJsonResult> {
  const cfg = readConfig();
  if (!cfg.ok) return cfg;
  const { provider, key } = cfg.config;
  const model = provider === 'anthropic' && o.model ? o.model : cfg.config.model;
  return provider === 'anthropic' ? askClaude(key, model, parts, o) : askGemini(key, model, parts, o);
}

/** Models answer JSON in a code fence or with a lead-in sentence now and then. Keep only the JSON. */
export function jsonOnly(text: string): string {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  if (t.startsWith('[') || t.startsWith('{')) return t;
  const start = t.search(/[[{]/);
  if (start < 0) return t;
  const end = t.lastIndexOf(t[start] === '[' ? ']' : '}');
  return end > start ? t.slice(start, end + 1) : t;
}

// ------------------------------------------------------------------ Claude

// Effort is only accepted by the newer model families; sending it to an older model is a 400.
const SUPPORTS_EFFORT = /^claude-(haiku|sonnet|opus|fable|mythos)-5/;

async function askClaude(key: string, model: string, parts: Part[], o: AskOptions): Promise<LlmJsonResult> {
  // The SDK already retries rate limits and overload twice, so there is no retry loop here.
  const client = new Anthropic({ apiKey: key, timeout: o.timeoutMs, maxRetries: 2 });
  const content: Anthropic.ContentBlockParam[] = parts.map((p) =>
    p.kind === 'pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: p.base64 } }
      : { type: 'text', text: p.text },
  );

  try {
    const res = await client.messages.create({
      model,
      max_tokens: o.maxTokens,
      // These jobs are reading and rewording, not hard reasoning, so keep thinking short and cheap.
      ...(SUPPORTS_EFFORT.test(model) ? { output_config: { effort: 'low' as const } } : {}),
      messages: [{ role: 'user', content }],
    });
    // Counts and ids only, never prompt text, so this can be matched against the Anthropic Console's usage.
    const u = res.usage;
    console.info(
      `[llm] anthropic ${res.model} in=${u.input_tokens} out=${u.output_tokens}` +
        ` cache_write=${u.cache_creation_input_tokens ?? 0} cache_read=${u.cache_read_input_tokens ?? 0}` +
        ` stop=${res.stop_reason} request=${res._request_id ?? '?'}`,
    );
    if (res.stop_reason === 'refusal') return { ok: false, reason: 'The AI declined to answer that.' };
    if (res.stop_reason === 'max_tokens') return { ok: false, reason: o.cutOffReason ?? 'The AI answer was cut off. Try less text, or fewer pages.' };
    const text = res.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
    if (!text) return { ok: false, reason: 'The AI returned an empty answer.' };
    return { ok: true, text: o.json ? jsonOnly(text) : text };
  } catch (e) {
    if (e instanceof Anthropic.APIConnectionTimeoutError) return { ok: false, reason: o.timeoutReason };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, reason: 'Could not reach the AI service.' };
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, reason: 'The AI key was rejected. Check ANTHROPIC_API_KEY in .env.' };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, reason: 'The AI service is busy right now. Try again in a minute.' };
    if (e instanceof Anthropic.APIError) return { ok: false, reason: `The AI service answered ${e.status}. ${e.message}`.trim().slice(0, 240) };
    return { ok: false, reason: 'The AI request failed.' };
  }
}

// ------------------------------------------------------------------ Gemini

async function askGemini(key: string, model: string, parts: Part[], o: AskOptions): Promise<LlmJsonResult> {
  const geminiParts = parts.map((p) =>
    p.kind === 'pdf' ? { inlineData: { mimeType: 'application/pdf', data: p.base64 } } : { text: p.text },
  );
  try {
    const send = () =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        // The key goes in a header, never in the URL, so it can't end up in logs.
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: geminiParts }],
          ...(o.json ? { generationConfig: { responseMimeType: 'application/json', temperature: 0 } } : {}),
        }),
        signal: AbortSignal.timeout(o.timeoutMs),
      });
    let res = await send();
    // "High demand" (503) and rate limits (429) are usually over in seconds, so try once more.
    if (res.status === 503 || res.status === 429) {
      await new Promise((r) => setTimeout(r, 3000));
      res = await send();
    }
    if (!res.ok) {
      const detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? '';
      return { ok: false, reason: `The AI service answered ${res.status}. ${detail}`.trim().slice(0, 240) };
    }
    const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
    return text ? { ok: true, text } : { ok: false, reason: 'The AI returned an empty answer.' };
  } catch (e) {
    return { ok: false, reason: e instanceof Error && e.name === 'TimeoutError' ? o.timeoutReason : 'Could not reach the AI service.' };
  }
}
