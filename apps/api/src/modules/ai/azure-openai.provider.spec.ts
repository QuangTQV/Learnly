import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { AzureOpenAiProvider, toStrictJsonSchema } from './azure-openai.provider';
import { lessonPlanSchema, requestAssistSchema } from './prompts';

/** Hợp đồng giữa AzureOpenAiProvider và Azure OpenAI Chat Completions qua một server HTTP giả. */
const plan = {
  title: 'Phân số', objectives: ['Cộng phân số khác mẫu'], materials: [], activities: [{ minutes: 60, name: 'Luyện tập', description: '1/2 + 1/3' }],
  homework: '', differentiation: '', assessment: '', tutorNotes: '',
};

function completion(message: Record<string, unknown>, finish_reason = 'stop') {
  return {
    id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: 'gpt-5-2025-08-07',
    choices: [{ index: 0, finish_reason, message: { role: 'assistant', content: null, refusal: null, ...message } }],
    usage: { prompt_tokens: 1200, completion_tokens: 800, total_tokens: 2000, prompt_tokens_details: { cached_tokens: 200 } },
  };
}

describe('AzureOpenAiProvider (hợp đồng API)', () => {
  let server: Server;
  let last: { url: string; headers: IncomingMessage['headers']; body: Record<string, unknown> } | null = null;
  let reply: Record<string, unknown> = {};
  const env = { ...process.env };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        last = { url: req.url ?? '', headers: req.headers, body: JSON.parse(raw) };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    process.env.AZURE_OPENAI_ENDPOINT = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.AZURE_OPENAI_API_KEY = 'azure-test-key';
    process.env.AZURE_OPENAI_PRICE_INPUT = '1.25';
    process.env.AZURE_OPENAI_PRICE_OUTPUT = '10';
    process.env.AZURE_OPENAI_PRICE_CACHED_INPUT = '0.125';
    delete process.env.AZURE_OPENAI_REASONING_EFFORT;
  });

  afterAll(async () => {
    process.env = env;
    await new Promise((r) => server.close(r));
  });

  it('gọi đúng deployment, gửi JSON Schema strict + reasoning_effort và đọc kết quả', async () => {
    reply = completion({ content: JSON.stringify(plan) });
    const llm = new AzureOpenAiProvider('learnly-gpt', true);
    const res = await llm.generate({ system: 'Hệ thống', user: 'Soạn giáo án', schema: lessonPlanSchema, effort: 'medium' });

    expect(res).toMatchObject({ ok: true, model: 'gpt-5-2025-08-07', output: plan, usage: { inputTokens: 1000, cacheReadTokens: 200, outputTokens: 800 } });
    expect(last!.url).toMatch(/^\/openai\/deployments\/learnly-gpt\/chat\/completions\?api-version=2025-04-01-preview$/);
    expect(last!.headers['api-key']).toBe('azure-test-key');
    const body = last!.body as { messages: unknown[]; reasoning_effort: string; max_completion_tokens: number; response_format: { type: string; json_schema: { strict: boolean; schema: Record<string, unknown> } } };
    expect(body.messages).toEqual([{ role: 'system', content: 'Hệ thống' }, { role: 'user', content: 'Soạn giáo án' }]);
    expect(body.reasoning_effort).toBe('medium');
    expect(body).not.toHaveProperty('max_tokens');
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.response_format.json_schema.schema.required).toEqual(Object.keys(plan));
    // Chi phí theo bảng giá cấu hình: 1000×1.25 + 200×0.125 + 800×10
    expect(llm.costMicroUsd(res.model, res.usage)).toBe(1250 + 25 + 8000);
  });

  it('không gửi reasoning_effort khi AZURE_OPENAI_REASONING_EFFORT=off', async () => {
    process.env.AZURE_OPENAI_REASONING_EFFORT = 'off';
    reply = completion({ content: JSON.stringify(plan) });
    await new AzureOpenAiProvider('gpt-41', true).generate({ system: 's', user: 'u', schema: lessonPlanSchema, effort: 'high' });
    expect(last!.body).not.toHaveProperty('reasoning_effort');
    delete process.env.AZURE_OPENAI_REASONING_EFFORT;
  });

  it('nhận diện từ chối, bộ lọc nội dung, bị cắt cụt và JSON sai', async () => {
    const llm = new AzureOpenAiProvider('learnly-gpt', true);
    const gen = () => llm.generate({ system: 's', user: 'u', schema: lessonPlanSchema, effort: 'low' });
    reply = completion({ refusal: 'Xin lỗi, tôi không thể hỗ trợ.' });
    expect(await gen()).toMatchObject({ ok: false, reason: 'refused' });
    reply = completion({ content: '' }, 'content_filter');
    expect(await gen()).toMatchObject({ ok: false, reason: 'refused' });
    reply = completion({ content: '{"title":"Phân' }, 'length');
    expect(await gen()).toMatchObject({ ok: false, reason: 'truncated' });
    reply = completion({ content: JSON.stringify({ title: 'thiếu trường' }) });
    expect(await gen()).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('JSON Schema đáp ứng chế độ strict (mọi object khóa thuộc tính, nullable giữ nguyên)', () => {
    const schema = toStrictJsonSchema(requestAssistSchema({ subjects: ['toan'], grades: ['lop_9'], goals: ['on_thi'] }));
    const objects: Record<string, unknown>[] = [];
    const walk = (n: unknown) => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (n && typeof n === 'object') {
        const o = n as Record<string, unknown>;
        if (o.type === 'object') objects.push(o);
        Object.values(o).forEach(walk);
      }
    };
    walk(schema);
    expect(objects.length).toBeGreaterThanOrEqual(2);
    for (const o of objects) {
      expect(o.additionalProperties).toBe(false);
      expect(o.required).toEqual(Object.keys(o.properties as object));
    }
    expect(JSON.stringify(schema)).not.toMatch(/9007199254740991|\$schema/);
  });
});

describe('createLlmProvider', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });

  it('chọn Azure OpenAI theo AI_PROVIDER, model = deployment, tự bật khi đủ cấu hình', async () => {
    const { createLlmProvider } = await import('./providers');
    Object.assign(process.env, { AI_PROVIDER: 'azure-openai', AZURE_OPENAI_ENDPOINT: 'https://x.openai.azure.com/', AZURE_OPENAI_API_KEY: 'k', AZURE_OPENAI_DEPLOYMENT: 'learnly-gpt' });
    delete process.env.AI_ENABLED; delete process.env.AI_MODEL;
    const p = createLlmProvider();
    expect(p).toMatchObject({ name: 'azure-openai', model: 'learnly-gpt', enabled: true });
    delete process.env.AZURE_OPENAI_API_KEY;
    expect(createLlmProvider().enabled).toBe(false);
    process.env.AI_PROVIDER = 'khong-co';
    expect(() => createLlmProvider()).toThrow(/anthropic, azure-openai/);
  });
});
