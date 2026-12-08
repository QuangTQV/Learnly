import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { AnthropicProvider, anthropicCostMicroUsd as costMicroUsd } from './anthropic.provider';
import { lessonPlanSchema } from './prompts';

/**
 * Kiểm tra hợp đồng giữa AnthropicProvider và Messages API qua một server HTTP giả:
 * request gửi đi đúng định dạng (model, structured output, effort, fallback) và response được đọc đúng.
 */
const plan = {
  title: 'Phân số', objectives: ['Cộng phân số khác mẫu'], materials: [], activities: [{ minutes: 60, name: 'Luyện tập', description: '1/2 + 1/3' }],
  homework: '', differentiation: '', assessment: '', tutorNotes: '',
};

describe('AnthropicProvider (hợp đồng API)', () => {
  let server: Server;
  let last: { headers: IncomingMessage['headers']; body: Record<string, unknown> } | null = null;
  let reply: Record<string, unknown> = {};
  const env = { ...process.env };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        last = { headers: req.headers, body: JSON.parse(raw) };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_sequence: null,
          usage: { input_tokens: 1200, output_tokens: 800, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          ...reply,
        }));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ANTHROPIC_API_KEY = 'test-key';
  });

  afterAll(async () => {
    process.env = env;
    await new Promise((r) => server.close(r));
  });

  it('gửi structured output + effort + fallback mặc định và đọc kết quả', async () => {
    reply = { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(plan) }] };
    const llm = new AnthropicProvider('claude-opus-5-5', true);
    const res = await llm.generate({ system: 'Hệ thống', user: 'Soạn giáo án', schema: lessonPlanSchema, effort: 'medium' });

    expect(res).toMatchObject({ ok: true, model: 'claude-opus-5-5', output: plan, usage: { inputTokens: 1200, outputTokens: 800 } });
    expect(last!.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(last!.headers['x-api-key'] ?? last!.headers.authorization).toMatch(/test-key/);
    const body = last!.body as { model: string; fallbacks: unknown; system: string; output_config: { effort: string; format: { type: string; schema: { properties: object } } }; messages: unknown[] };
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.fallbacks).toBe('default');
    expect(body.system).toBe('Hệ thống');
    expect(body.messages).toEqual([{ role: 'user', content: 'Soạn giáo án' }]);
    expect(body.output_config.effort).toBe('medium');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(Object.keys(body.output_config.format.schema.properties)).toEqual(Object.keys(plan));
    // Không gửi các tham số bị Claude Opus 5.5 từ chối
    expect(body).not.toHaveProperty('thinking');
    expect(body).not.toHaveProperty('temperature');
  });

  it('nhận diện từ chối và bị cắt cụt', async () => {
    const llm = new AnthropicProvider('claude-opus-5-5', true);
    reply = { stop_reason: 'refusal', content: [], stop_details: { type: 'refusal', category: null, explanation: null } };
    expect(await llm.generate({ system: 's', user: 'u', schema: lessonPlanSchema, effort: 'low' })).toMatchObject({ ok: false, reason: 'refused' });
    reply = { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"title":"Phân' }] };
    expect(await llm.generate({ system: 's', user: 'u', schema: lessonPlanSchema, effort: 'low' })).toMatchObject({ ok: false, reason: 'truncated' });
  });

  it('tính chi phí theo bảng giá (micro-USD)', () => {
    expect(costMicroUsd('claude-opus-5-5', { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(4_000_000);
    expect(costMicroUsd('claude-opus-5-5', { inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 1000, cacheWriteTokens: 0 })).toBe(4000 + 20000 + 200);
    expect(costMicroUsd('model-la', { inputTokens: 10, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(50); // model chưa có giá: tính theo mức cao nhất
  });
});
