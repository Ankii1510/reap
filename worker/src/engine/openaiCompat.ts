import { RepoTools, TOOL_DEFINITIONS } from './repoTools';
import type { FixInput, FixOutput, ModelEngine } from './types';

export interface OpenAiCompatOptions {
  /** For example http://127.0.0.1:3001/v1 (FreeLLMAPI) or any OpenAI-compatible endpoint. */
  baseUrl: string;
  apiKey: string;
  /** Model id, or a routing name such as "auto" for FreeLLMAPI. */
  model?: string;
  /** Most tool-calling rounds per fix. */
  maxSteps?: number;
  requestTimeoutMs?: number;
  fetchFn?: typeof fetch;
}

interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

const SYSTEM = [
  'You repair abandoned JavaScript libraries by editing their source files with the tools you are given.',
  'You cannot run code or tests. Read the relevant files, reason about the failure, and make the smallest edit that fixes it.',
  'Use replace_in_file for edits. Call tools one step at a time and read the result before the next step.',
  'When you are finished, answer with one or two plain sentences and no tool call.',
].join(' ');

const MAX_CONTEXT_CHARS = 150_000;
const MAX_ERROR_TEXT = 200;

/** Replaces the oldest tool outputs with a short marker until the conversation fits. */
export function trimContext(messages: ChatMessage[], maxChars = MAX_CONTEXT_CHARS): void {
  const size = (): number => messages.reduce((n, m) => n + (m.content?.length ?? 0), 0);
  for (let i = 2; i < messages.length && size() > maxChars; i++) {
    const m = messages[i] as ChatMessage;
    if (m.role === 'tool' && m.content !== '[omitted to save space]') m.content = '[omitted to save space]';
  }
}

/**
 * Repairs a repo through any OpenAI-compatible chat endpoint. The model gets file tools that are
 * confined to the repo folder and cannot run code. The API key stays in this process.
 */
export class OpenAiCompatEngine implements ModelEngine {
  readonly name: string;
  private readonly model: string;
  private readonly url: string;
  private readonly maxSteps: number;
  private readonly requestTimeoutMs: number;
  private readonly doFetch: typeof fetch;

  constructor(private readonly opts: OpenAiCompatOptions) {
    if (!opts.apiKey) throw new Error('apiKey is required');
    const u = new URL(opts.baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('baseUrl must be http or https');
    this.url = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    this.model = opts.model ?? 'auto';
    this.maxSteps = opts.maxSteps ?? 24;
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 90_000;
    this.doFetch = opts.fetchFn ?? fetch;
    this.name = `openai-compatible (${this.model})`;
  }

  private async chat(messages: ChatMessage[], timeoutMs: number): Promise<{ message: ChatMessage; routedVia: string | null }> {
    const res = await this.doFetch(this.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.opts.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages, tools: TOOL_DEFINITIONS, tool_choice: 'auto', temperature: 0.2 }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, MAX_ERROR_TEXT);
      throw new Error(`the model endpoint answered ${res.status}${text ? `: ${text}` : ''}`);
    }
    const data = (await res.json()) as { choices?: { message?: ChatMessage }[] };
    const message = data.choices?.[0]?.message;
    if (!message) throw new Error('the model endpoint returned no message');
    return { message, routedVia: res.headers.get('x-routed-via') };
  }

  async fix(input: FixInput): Promise<FixOutput> {
    const tools = new RepoTools(input.workdir);
    const deadline = Date.now() + input.budgetSecs * 1000;
    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: input.prompt },
    ];
    const served = new Set<string>();
    let summary = '';
    let timedOut = false;
    let failed: string | null = null;
    let finished = false;

    for (let step = 0; step < this.maxSteps; step++) {
      const remaining = deadline - Date.now();
      if (remaining < 1000) {
        timedOut = true;
        break;
      }
      let reply: { message: ChatMessage; routedVia: string | null };
      try {
        reply = await this.chat(messages, Math.min(this.requestTimeoutMs, remaining));
      } catch (err) {
        const aborted = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        if (aborted) timedOut = true;
        failed = aborted ? 'the model request timed out' : err instanceof Error ? err.message.slice(0, MAX_ERROR_TEXT) : 'request failed';
        break;
      }
      if (reply.routedVia) served.add(reply.routedVia);

      const m = reply.message;
      const calls = Array.isArray(m.tool_calls) ? m.tool_calls : [];
      messages.push({ role: 'assistant', content: m.content ?? null, ...(calls.length > 0 ? { tool_calls: calls } : {}) });
      if (calls.length === 0) {
        summary = (m.content ?? '').trim();
        finished = true;
        break;
      }
      calls.forEach((call, i) => {
        const id = call.id || `call_${step}_${i}`;
        let result: string;
        try {
          const args: unknown = JSON.parse(call.function?.arguments || '{}');
          result =
            args !== null && typeof args === 'object' && !Array.isArray(args)
              ? tools.run(String(call.function?.name), args as Record<string, unknown>)
              : 'error: arguments must be a JSON object';
        } catch {
          result = 'error: arguments were not valid JSON';
        }
        messages.push({ role: 'tool', tool_call_id: id, content: result });
      });
      trimContext(messages);
    }

    if (!finished && !failed && !timedOut) failed = `stopped after ${this.maxSteps} steps without a final answer`;
    const via = served.size > 0 ? ` (served by ${[...served].join(', ')})` : '';
    const text = failed ? `${failed}${summary ? `. ${summary}` : ''}` : summary || 'done';
    return { summary: `${text}${via}`, timedOut, exitCode: failed ? 1 : 0 };
  }
}
