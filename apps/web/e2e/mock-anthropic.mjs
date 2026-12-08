/**
 * Server giả lập Anthropic Messages API cho kiểm thử giao diện: API chạy thật với SDK thật,
 * chỉ đổi ANTHROPIC_BASE_URL sang đây. Trả JSON cố định theo tính năng (nhận diện qua system prompt).
 */
import { createServer } from 'node:http';

const outputs = [
  ['Nhiệm vụ: soạn giáo án', {
    title: 'Giáo án: Hệ thức Vi-ét', objectives: ['Vận dụng hệ thức Vi-ét tính tổng và tích hai nghiệm'], materials: ['Phiếu bài tập'],
    activities: [{ minutes: 10, name: 'Khởi động', description: 'Ôn công thức nghiệm' }, { minutes: 80, name: 'Luyện tập', description: 'x² − 5x + 6 = 0 có x₁ + x₂ = 5' }],
    homework: 'Bài 25–28 SGK', differentiation: 'Giảm hệ số', assessment: 'Phiếu 5 câu', tutorNotes: 'Hay nhầm dấu tổng hai nghiệm',
  }],
  ['Nhiệm vụ: soạn phiếu bài tập', {
    title: 'Phiếu luyện tập Vi-ét', instructions: 'Làm trong 30 phút, trình bày đầy đủ.',
    questions: [
      { number: 1, type: 'MULTIPLE_CHOICE', difficulty: 'EASY', content: 'Tổng hai nghiệm của x² − 5x + 6 = 0 là', choices: ['−5', '5', '6', '−6'], answer: 'B. 5', solution: 'x₁ + x₂ = −b/a = 5' },
      { number: 2, type: 'ESSAY', difficulty: 'MEDIUM', content: 'Tìm m để x² − 2x + m = 0 có hai nghiệm trái dấu', choices: [], answer: 'm < 0', solution: 'Hai nghiệm trái dấu ⇔ ac < 0 ⇔ m < 0' },
    ],
  }],
  ['viết tiêu đề và phần giới thiệu hồ sơ', {
    headline: 'Gia sư Toán THCS – ôn thi vào 10 chắc chắn, kiên nhẫn với học sinh mất gốc',
    bio: 'Mình là sinh viên năm 3 ngành Sư phạm Toán. '.repeat(6).trim(), suggestions: ['Thêm kết quả thi của học sinh cũ'],
  }],
  ['trích xuất thành các trường', {
    subjectId: 'toan', gradeLevelId: 'lop_9', goalTagIds: ['on_thi_vao_10'], mode: 'ONLINE', sessionsPerWeek: 2, sessionMinutes: 90,
    budgetMin: 180000, budgetMax: 220000, preferredSlots: [{ dayOfWeek: 2, startMinute: 1140, endMinute: 1260 }, { dayOfWeek: 4, startMinute: 1140, endMinute: 1260 }],
    tutorGenderPref: 'FEMALE', description: 'Con học lớp 9, yếu phần hình học, cần ôn thi vào lớp 10 công lập. Mong gia sư kiên nhẫn.', missing: [],
  }],
  ['đọc CV / sơ yếu lý lịch', {
    isCv: true, headline: 'Gia sư Toán THCS từ CV – ôn thi vào 10, kèm học sinh mất gốc',
    bio: 'Tôi là sinh viên năm 4 ĐH Sư phạm Hà Nội, khoa Toán – Tin. '.repeat(4).trim(), tutorType: 'UNIVERSITY_STUDENT',
    educationSummary: 'SV năm 4 ĐH Sư phạm Hà Nội – Toán Tin', yearsExperience: 3,
    subjects: [{ subjectId: 'toan', gradeLevelIds: ['lop_8', 'lop_9'] }], goalTagIds: ['on_thi_vao_10'],
    teachesOnline: true, teachesOffline: null, provinceCode: null, gender: null, birthYear: null, suggestedHourlyRate: 180000,
    credentialsToUpload: ['Thẻ sinh viên ĐH Sư phạm Hà Nội'], missing: ['Lịch rảnh trong tuần'],
  }],
];

export function startMockAnthropic(port) {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      const hit = outputs.find(([k]) => String(body.system ?? '').includes(k));
      res.writeHead(hit ? 200 : 400, { 'content-type': 'application/json' });
      if (!hit) return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'mock: unknown feature' } }));
      res.end(JSON.stringify({
        id: 'msg_mock', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(hit[1]) }],
        usage: { input_tokens: 900, output_tokens: 600, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      }));
    });
  });
  return new Promise((r) => server.listen(port, () => r(server)));
}
