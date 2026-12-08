import { Logger } from '@nestjs/common';
import { AzureOpenAI } from 'openai';
import * as z from 'zod/v4';
import type { Effort, LlmProvider, LlmRequest, LlmResult, LlmUsage } from './llm';

/**
 * Nhà cung cấp Azure OpenAI (Chat Completions + structured output dạng JSON Schema strict).
 * Là file duy nhất import SDK openai.
 *
 * Cấu hình (.env):
 *   AI_PROVIDER=azure-openai
 *   AZURE_OPENAI_ENDPOINT=https://<resource>.openai.azure.com/
 *   AZURE_OPENAI_API_KEY=...
 *   AZURE_OPENAI_DEPLOYMENT=<tên deployment>        (hoặc AI_MODEL)
 *   AZURE_OPENAI_API_VERSION=2025-04-01-preview     (tùy chọn)
 *   AZURE_OPENAI_REASONING_EFFORT=auto|off          (off cho model không suy luận, VD gpt-4.1)
 *   AZURE_OPENAI_PRICE_INPUT / _OUTPUT / _CACHED_INPUT  USD cho 1 triệu token, theo model đã deploy
 */

export const AZURE_DEFAULT_API_VERSION = '2025-04-01-preview';

export function azureOpenAiHasCredentials() {
  return !!(process.env.AZURE_OPENAI_ENDPOINT && process.env.AZURE_OPENAI_API_KEY && (process.env.AZURE_OPENAI_DEPLOYMENT || process.env.AI_MODEL));
}

export function azureOpenAiDefaultModel() {
  return process.env.AZURE_OPENAI_DEPLOYMENT ?? '';
}

interface Price { input: number; output: number; cachedInput: number }

/** Giá Azure phụ thuộc model đã deploy và hợp đồng, nên lấy từ cấu hình; thiếu thì tính theo mức cao để trần ngân sách an toàn. */
export const AZURE_FALLBACK_PRICE: Price = { input: 5, output: 25, cachedInput: 0.5 };

function priceFromEnv(logger: Logger | null): Price {
  const num = (k: string) => (process.env[k] ? Number(process.env[k]) : NaN);
  const p = { input: num('AZURE_OPENAI_PRICE_INPUT'), output: num('AZURE_OPENAI_PRICE_OUTPUT'), cachedInput: num('AZURE_OPENAI_PRICE_CACHED_INPUT') };
  if (Number.isNaN(p.input) || Number.isNaN(p.output)) {
    logger?.warn(`Chưa đặt AZURE_OPENAI_PRICE_INPUT/OUTPUT — tạm tính ${AZURE_FALLBACK_PRICE.input}/${AZURE_FALLBACK_PRICE.output} USD/1M token`);
    return AZURE_FALLBACK_PRICE;
  }
  return { input: p.input, output: p.output, cachedInput: Number.isNaN(p.cachedInput) ? p.input : p.cachedInput };
}

/**
 * Chuyển zod → JSON Schema đáp ứng chế độ strict của OpenAI:
 * mọi object có additionalProperties=false và required = toàn bộ thuộc tính; bỏ các từ khóa không cần thiết.
 */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: 'draft-7', io: 'output' }) as Record<string, unknown>;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$schema') continue;
      // zod sinh giới hạn số nguyên an toàn của JS cho .int(); không mang ý nghĩa nghiệp vụ
      if ((k === 'minimum' || k === 'maximum') && typeof v === 'number' && Math.abs(v) >= Number.MAX_SAFE_INTEGER) continue;
      out[k] = walk(v);
    }
    if (out.type === 'object' && out.properties) {
      out.additionalProperties = false;
      out.required = Object.keys(out.properties as object);
    }
    return out;
  };
  return walk(json) as Record<string, unknown>;
}

const EFFORT: Record<Effort, 'low' | 'medium' | 'high'> = { low: 'low', medium: 'medium', high: 'high' };

export class AzureOpenAiProvider implements LlmProvider {
  readonly name = 'azure-openai';
  readonly enabled: boolean;
  private readonly client: AzureOpenAI | null;
  private readonly price: Price;
  private readonly reasoning: boolean;

  /** model = tên deployment trên Azure. */
  constructor(readonly model: string, enabled: boolean) {
    this.enabled = enabled;
    this.price = priceFromEnv(enabled ? new Logger('AI') : null);
    this.reasoning = (process.env.AZURE_OPENAI_REASONING_EFFORT ?? 'auto') !== 'off';
    this.client = enabled
      ? new AzureOpenAI({
        endpoint: process.env.AZURE_OPENAI_ENDPOINT,
        apiKey: process.env.AZURE_OPENAI_API_KEY,
        apiVersion: process.env.AZURE_OPENAI_API_VERSION ?? AZURE_DEFAULT_API_VERSION,
        deployment: model,
        timeout: 180_000,
        maxRetries: 1,
      })
      : null;
  }

  costMicroUsd(_model: string, u: LlmUsage): number {
    const p = this.price;
    return Math.round(u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cachedInput);
  }

  async generate<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
    if (!this.client) throw new Error('AI chưa được cấu hình');
    const res = await this.client.chat.completions.create({
      model: this.model,
      // Với model suy luận, giới hạn này gồm cả token suy luận
      max_completion_tokens: req.maxTokens ?? 32000,
      ...(this.reasoning ? { reasoning_effort: EFFORT[req.effort] } : {}),
      messages: [
        { role: 'system', content: req.system },
        {
          role: 'user',
          content: req.images?.length
            ? [...req.images.map((i) => ({ type: 'image_url' as const, image_url: { url: `data:${i.mediaType};base64,${i.base64}` } })), { type: 'text' as const, text: req.user }]
            : req.user,
        },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'output', strict: true, schema: toStrictJsonSchema(req.schema) } },
    });
    // prompt_tokens đã gồm phần đọc từ cache; tách ra để tính giá đúng
    const cached = res.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const usage: LlmUsage = {
      inputTokens: (res.usage?.prompt_tokens ?? 0) - cached,
      outputTokens: res.usage?.completion_tokens ?? 0,
      cacheReadTokens: cached,
      cacheWriteTokens: 0,
    };
    const model = res.model || this.model;
    const choice = res.choices[0];
    if (!choice || choice.message.refusal || choice.finish_reason === 'content_filter') return { ok: false, reason: 'refused', model, usage };
    if (choice.finish_reason === 'length') return { ok: false, reason: 'truncated', model, usage };
    let json: unknown;
    try { json = JSON.parse(choice.message.content ?? ''); } catch { return { ok: false, reason: 'invalid', model, usage }; }
    const parsed = req.schema.safeParse(json);
    if (!parsed.success) return { ok: false, reason: 'invalid', model, usage };
    return { ok: true, output: parsed.data, model, usage };
  }
}
