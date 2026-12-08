'use client';
import { Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import type { ProfileWriterOutput, RequestAssistOutput, SessionNoteOutput } from '@learnly/shared';
import { AiDisclaimer, AiQuota, useAiStatus } from '../ai';
import { Alert, Button } from '../ui';
import { post } from '@/lib/api';

/** Khung AI gọn nhẹ, mở ra khi người dùng cần — không chen vào luồng chính. */
function AiPanel({ title, desc, open, setOpen, children }: { title: string; desc: string; open: boolean; setOpen: (v: boolean) => void; children: React.ReactNode }) {
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-xl border border-dashed border-violet-300 bg-violet-50/60 p-3 text-left hover:bg-violet-50">
        <Sparkles className="h-5 w-5 shrink-0 text-violet-600" />
        <span><span className="block text-sm font-semibold text-violet-900">{title}</span><span className="block text-xs text-violet-700">{desc}</span></span>
      </button>
    );
  }
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-violet-900"><Sparkles className="h-4 w-4" /> {title}</p>
        <button type="button" onClick={() => setOpen(false)} aria-label="Đóng" className="text-violet-500 hover:text-violet-800"><X className="h-4 w-4" /></button>
      </div>
      {children}
    </div>
  );
}

function useAiCall<T>(path: string) {
  const status = useAiStatus();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (body: unknown): Promise<T | null> => {
    setPending(true); setError(null);
    try { return (await post<{ output: T }>(path, body)).output; } catch (e) { setError((e as Error).message); return null; } finally { setPending(false); status.reload(); }
  };
  const blocked = !status.data?.enabled || status.data.remaining === 0;
  return { run, pending, error, status: status.data, blocked };
}

/** Gia sư: viết tiêu đề + giới thiệu hồ sơ từ vài ý kể nhanh. */
export function AiProfileWriter({ onApply }: { onApply: (o: ProfileWriterOutput) => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const ai = useAiCall<ProfileWriterOutput>('/ai/profile-writer');
  return (
    <AiPanel title="Viết giúp bằng AI" desc="Kể vài ý về bản thân — AI viết tiêu đề và phần giới thiệu thuyết phục, không bịa thông tin." open={open} setOpen={setOpen}>
      <div className="space-y-3">
        <textarea className="input min-h-24 bg-white" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000}
          placeholder="VD: SV năm 3 Sư phạm Toán, đã kèm 4 bạn lớp 9 ôn thi vào 10, 3 bạn đỗ trường công lập. Dạy chậm, chắc, hay cho bài tập về nhà và nhắn phụ huynh sau mỗi buổi." />
        <p className="text-xs text-slate-500">AI dùng thêm môn dạy, học vấn và bằng cấp đã lưu trong hồ sơ của bạn.</p>
        <AiQuota status={ai.status} />
        <Alert>{ai.error}</Alert>
        <Button size="sm" loading={ai.pending} disabled={ai.blocked || notes.trim().length < 20} onClick={async () => {
          const o = await ai.run({ roughNotes: notes });
          if (o) { onApply(o); setSuggestions(o.suggestions); }
        }}><Sparkles className="h-4 w-4" /> Viết tiêu đề & giới thiệu</Button>
        {suggestions && (
          <div className="rounded-lg bg-white p-3 text-sm">
            <Alert kind="success">Đã điền vào ô Tiêu đề và Giới thiệu bên dưới. Đọc lại, chỉnh sửa rồi bấm Lưu.</Alert>
            {suggestions.length > 0 && <><p className="mt-2 font-medium">Để hồ sơ thuyết phục hơn, bạn nên bổ sung:</p><ul className="mt-1 list-disc pl-5 text-slate-700">{suggestions.map((s) => <li key={s}>{s}</li>)}</ul></>}
            <div className="mt-2"><AiDisclaimer /></div>
          </div>
        )}
      </div>
    </AiPanel>
  );
}

/** Gia sư: viết nhận xét gửi phụ huynh từ ghi chép nhanh sau buổi học. */
export function AiSessionNote({ sessionId, onApply }: { sessionId: string; onApply: (o: SessionNoteOutput) => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [nextFocus, setNextFocus] = useState<string | null>(null);
  const ai = useAiCall<SessionNoteOutput>('/ai/session-note');
  return (
    <AiPanel title="Viết nhận xét bằng AI" desc="Ghi nhanh vài ý (kể cả viết tắt) — AI viết thành nhận xét rõ ràng gửi phụ huynh." open={open} setOpen={setOpen}>
      <div className="space-y-3">
        <textarea className="input min-h-20 bg-white" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000}
          placeholder="VD: ôn hệ thức vi-ét, làm đc 4/5 bài, còn nhầm dấu tổng 2 nghiệm. btvn bài 3-6 sgk. tập trung tốt" />
        <AiQuota status={ai.status} />
        <Alert>{ai.error}</Alert>
        <Button size="sm" loading={ai.pending} disabled={ai.blocked || notes.trim().length < 10} onClick={async () => {
          const o = await ai.run({ sessionId, roughNotes: notes });
          if (o) { onApply(o); setNextFocus(o.nextFocus); }
        }}><Sparkles className="h-4 w-4" /> Viết nhận xét</Button>
        {nextFocus !== null && (
          <div className="space-y-1 text-sm">
            <Alert kind="success">Đã điền nhận xét, nội dung đã học và bài về nhà. Kiểm tra lại trước khi ghi nhận.</Alert>
            {nextFocus && <p className="text-slate-700"><b>Gợi ý buổi sau:</b> {nextFocus}</p>}
          </div>
        )}
      </div>
    </AiPanel>
  );
}

/** Phụ huynh: mô tả tự do → AI điền sẵn biểu mẫu tìm gia sư. */
export function AiRequestAssist({ onApply }: { onApply: (o: RequestAssistOutput) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [missing, setMissing] = useState<string[] | null>(null);
  const ai = useAiCall<RequestAssistOutput>('/ai/request-assist');
  if (ai.status && !ai.status.enabled) return null;
  return (
    <AiPanel title="Mô tả nhanh, AI điền giúp" desc="Viết như đang nhắn tin — AI điền sẵn môn, lớp, lịch học, ngân sách vào biểu mẫu." open={open} setOpen={setOpen}>
      <div className="space-y-3">
        <textarea className="input min-h-24 bg-white" value={text} onChange={(e) => setText(e.target.value)} maxLength={1500}
          placeholder="VD: Con mình lớp 9, yếu hình học, cần ôn thi vào 10. Học online tối thứ 3, 5 và sáng chủ nhật, mỗi buổi 1 tiếng rưỡi, khoảng 200k/giờ. Muốn cô giáo kiên nhẫn." />
        <AiQuota status={ai.status} />
        <Alert>{ai.error}</Alert>
        <Button size="sm" loading={ai.pending} disabled={ai.blocked || text.trim().length < 15} onClick={async () => {
          const o = await ai.run({ text });
          if (o) { onApply(o); setMissing(o.missing); }
        }}><Sparkles className="h-4 w-4" /> Điền vào biểu mẫu</Button>
        {missing && (
          <div className="text-sm">
            <Alert kind="success">Đã điền sẵn các mục bên dưới. Bạn kiểm tra lại và bổ sung phần còn thiếu nhé.</Alert>
            {missing.length > 0 && <ul className="mt-2 list-disc pl-5 text-slate-700">{missing.map((m) => <li key={m}>{m}</li>)}</ul>}
          </div>
        )}
      </div>
    </AiPanel>
  );
}
