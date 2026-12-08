import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { Logger } from '@nestjs/common';
import type { LlmProvider, LlmRequest, LlmResult, LlmUsage } from './llm';

/** Nhà cung cấp Anthropic (Claude). Là file duy nhất import SDK Anthropic. */

/** Giá USD cho 1 triệu token = micro-USD cho 1 token. */
const PRICING: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

/** Giá dùng khi gặp model chưa có trong bảng: lấy mức đắt nhất để trần ngân sách không bị đánh giá thấp. */
const MAX_PRICE = Object.values(PRICING).reduce((m, p) => ({
  input: Math.max(m.input, p.input), output: Math.max(m.output, p.output), cacheRead: Math.max(m.cacheRead, p.cacheRead), cacheWrite: Math.max(m.cacheWrite, p.cacheWrite),
}));
const warned = new Set<string>();

export function anthropicCostMicroUsd(model: string, u: LlmUsage): number {
  let p = PRICING[model];
  if (!p) {
    if (!warned.has(model)) { warned.add(model); new Logger('AI').warn(`Chưa có bảng giá cho model "${model}", tạm tính theo mức giá cao nhất`); }
    p = MAX_PRICE;
  }
  return Math.round(u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite);
}

export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';

/** Có thông tin xác thực Anthropic trong môi trường hay không (API key / token). */
export function anthropicHasCredentials() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  readonly enabled: boolean;
  private readonly client: Anthropic | null;

  constructor(readonly model: string, enabled: boolean) {
    this.enabled = enabled;
    // Thông tin xác thực lấy từ môi trường (ANTHROPIC_API_KEY hoặc hồ sơ `ant auth login`)
    this.client = enabled ? new Anthropic({ timeout: 180_000, maxRetries: 1 }) : null;
  }

  costMicroUsd(model: string, usage: LlmUsage) { return anthropicCostMicroUsd(model, usage); }

  async generate<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
    if (!this.client) throw new Error('AI chưa được cấu hình');
    // Dùng create (không phải parse) để tự kiểm tra stop_reason trước khi đọc JSON: khi bị cắt cụt hoặc bị từ chối,
    // parse của SDK sẽ ném lỗi và làm mất số liệu token cần cho việc tính chi phí.
    const res = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: req.maxTokens ?? 16000,
      // Khi model chính từ chối (bộ lọc an toàn), API tự chạy lại trên model dự phòng phù hợp
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: req.system,
      messages: [{
        role: 'user',
        content: req.images?.length
          ? [...req.images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mediaType, data: i.base64 } })), { type: 'text' as const, text: req.user }]
          : req.user,
      }],
      output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) },
    });
    const usage: LlmUsage = {
      inputTokens: res.usage.input_tokens,
      outputTokens: res.usage.output_tokens,
      cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
    };
    if (res.stop_reason === 'refusal') return { ok: false, reason: 'refused', model: res.model, usage };
    if (res.stop_reason === 'max_tokens') return { ok: false, reason: 'truncated', model: res.model, usage };
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    let json: unknown;
    try { json = JSON.parse(text); } catch { return { ok: false, reason: 'invalid', model: res.model, usage }; }
    const parsed = req.schema.safeParse(json);
    if (!parsed.success) return { ok: false, reason: 'invalid', model: res.model, usage };
    return { ok: true, output: parsed.data, model: res.model, usage };
  }
}
