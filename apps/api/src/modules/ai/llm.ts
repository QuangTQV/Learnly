import type * as z from 'zod/v4';

/**
 * Cổng gọi LLM. Toàn bộ tính năng AI đi qua đây để có một chỗ duy nhất cho:
 * chọn model, đếm token/chi phí, xử lý từ chối (refusal) và lỗi. Không gắn chặt nghiệp vụ vào nhà cung cấp:
 * file này không import SDK của nhà cung cấp nào.
 */
export type Effort = 'low' | 'medium' | 'high';

export interface LlmRequest<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  effort: Effort;
  maxTokens?: number;
  /** Ảnh gửi kèm (VD CV chụp bằng điện thoại). Nhà cung cấp tự chuyển sang định dạng của mình. */
  images?: { mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string }[];
}

export interface LlmUsage { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }

export type LlmResult<T> =
  | { ok: true; output: T; model: string; usage: LlmUsage }
  | { ok: false; reason: 'refused' | 'truncated' | 'invalid'; model: string; usage: LlmUsage };

/**
 * Hợp đồng mà mọi nhà cung cấp LLM phải đáp ứng. AiService chỉ biết interface này;
 * thêm nhà cung cấp mới = viết một lớp implements LlmProvider + đăng ký trong providers.ts.
 */
export interface LlmProvider {
  /** Tên nhà cung cấp (anthropic, ...), lưu kèm model để báo cáo. */
  readonly name: string;
  /** Model mặc định đang dùng. */
  readonly model: string;
  readonly enabled: boolean;
  generate<T>(req: LlmRequest<T>): Promise<LlmResult<T>>;
  /** Chi phí của một lượt gọi (micro-USD). Mỗi nhà cung cấp tự giữ bảng giá của mình. */
  costMicroUsd(model: string, usage: LlmUsage): number;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
