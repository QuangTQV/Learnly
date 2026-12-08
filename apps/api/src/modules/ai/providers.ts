import { Logger } from '@nestjs/common';
import { config } from '../../common/config';
import { ANTHROPIC_DEFAULT_MODEL, AnthropicProvider, anthropicHasCredentials } from './anthropic.provider';
import { AzureOpenAiProvider, azureOpenAiDefaultModel, azureOpenAiHasCredentials } from './azure-openai.provider';
import type { LlmProvider } from './llm';

/**
 * Danh sách nhà cung cấp LLM. Thêm nhà cung cấp mới:
 *   1. Viết lớp implements LlmProvider (xem anthropic.provider.ts),
 *   2. Đăng ký ở đây: model mặc định, cách nhận biết đã có thông tin xác thực, cách khởi tạo,
 *   3. Đặt AI_PROVIDER=<tên> (và AI_MODEL nếu cần) trong .env.
 */
interface ProviderEntry {
  defaultModel(): string;
  hasCredentials(): boolean;
  create(model: string, enabled: boolean): LlmProvider;
}

export const LLM_PROVIDERS: Record<string, ProviderEntry> = {
  anthropic: {
    defaultModel: () => ANTHROPIC_DEFAULT_MODEL,
    hasCredentials: anthropicHasCredentials,
    create: (model, enabled) => new AnthropicProvider(model, enabled),
  },
  // model = tên deployment trên Azure (AZURE_OPENAI_DEPLOYMENT hoặc AI_MODEL)
  'azure-openai': {
    defaultModel: azureOpenAiDefaultModel,
    hasCredentials: azureOpenAiHasCredentials,
    create: (model, enabled) => new AzureOpenAiProvider(model, enabled),
  },
};

export function createLlmProvider(): LlmProvider {
  const name = config.aiProvider;
  const entry = LLM_PROVIDERS[name];
  if (!entry) throw new Error(`AI_PROVIDER="${name}" không hợp lệ. Hỗ trợ: ${Object.keys(LLM_PROVIDERS).join(', ')}`);
  // AI_ENABLED=true/false ghi đè; nếu không đặt thì bật khi có thông tin xác thực của nhà cung cấp đã chọn
  const enabled = config.aiEnabledOverride ?? entry.hasCredentials();
  const model = config.aiModel ?? entry.defaultModel();
  new Logger('AI').log(enabled ? `AI bật: ${name} / ${model}` : 'AI chưa bật (thiếu thông tin xác thực)');
  return entry.create(model, enabled);
}
