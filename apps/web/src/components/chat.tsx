'use client';
import { MAX_MESSAGE_FILES, PREPAYMENT_WARNING } from '@learnly/shared';
import { CheckCheck, FileText, Flag, Loader2, Paperclip, Send, X } from 'lucide-react';
import { ClipboardEvent, useEffect, useRef, useState } from 'react';
import { uploadFile } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Alert, Button } from './ui';

export interface Attachment { id: string; mimeType: string; url: string }
export interface ChatMessage { id: string; senderId: string | null; body: string; flags: string[]; createdAt: string; attachments?: Attachment[]; senderName?: string | null }

function Attachments({ items, mine }: { items: Attachment[]; mine: boolean }) {
  if (!items.length) return null;
  const images = items.filter((a) => a.mimeType.startsWith('image/'));
  const docs = items.filter((a) => !a.mimeType.startsWith('image/'));
  return (
    <div className="mt-1 space-y-1.5">
      {images.length > 0 && (
        <div className={`grid gap-1.5 ${images.length > 1 ? 'grid-cols-2' : ''}`}>
          {images.map((a) => (
            <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl bg-slate-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.url} alt="Ảnh đính kèm" loading="lazy" className="max-h-64 w-full object-cover" />
            </a>
          ))}
        </div>
      )}
      {docs.map((a) => (
        <a key={a.id} href={a.url} target="_blank" rel="noreferrer"
          className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium ${mine ? 'bg-brand-800/60 text-white' : 'bg-slate-100 text-slate-700'}`}>
          <FileText className="h-4 w-4 shrink-0" /> Tệp PDF
        </a>
      ))}
    </div>
  );
}

/**
 * Danh sách tin nhắn. `othersLastReadAt`: người kia đã đọc tới đâu → hiện "Đã xem" dưới tin cuối của mình.
 * `staffLabel`: hội thoại hỗ trợ — tin không phải của mình hiển thị tên này.
 */
export function MessageList({ messages, meId, othersLastReadAt, onReport, nameOf }: {
  messages: ChatMessage[]; meId: string | undefined; othersLastReadAt?: string | null;
  onReport?: (m: ChatMessage) => void; nameOf?: (m: ChatMessage) => string | null;
}) {
  const lastMine = [...messages].reverse().find((m) => m.senderId === meId);
  return (
    <>
      {messages.map((m) => {
        if (!m.senderId) return <div key={m.id} className="mx-auto max-w-md whitespace-pre-line rounded-xl bg-white px-3 py-2 text-center text-xs text-slate-500 shadow-sm">{m.body}</div>;
        const mine = m.senderId === meId;
        const name = !mine ? nameOf?.(m) : null;
        const seen = mine && m.id === lastMine?.id && othersLastReadAt && new Date(othersLastReadAt) >= new Date(m.createdAt);
        return (
          <div key={m.id} className={`group flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
            {name && <span className="mb-0.5 ml-1 text-xs font-medium text-slate-500">{name}</span>}
            <div className={`flex ${mine ? 'justify-end' : 'justify-start'} max-w-full`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${mine ? 'bg-brand-700 text-white' : 'bg-white shadow-sm'}`}>
                {m.body && <p className="whitespace-pre-line break-words">{m.body}</p>}
                <Attachments items={m.attachments ?? []} mine={mine} />
                <p className={`mt-0.5 text-xs ${mine ? 'text-brand-100' : 'text-slate-400'}`}>{formatDateTime(m.createdAt)}</p>
                {m.flags.includes('prepayment_request') && (
                  <p role="alert" className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">⚠️ {PREPAYMENT_WARNING}</p>
                )}
              </div>
              {!mine && onReport && <button onClick={() => onReport(m)} className="ml-1 self-center p-1 text-slate-300 opacity-0 hover:text-rose-500 group-hover:opacity-100" aria-label="Báo cáo"><Flag className="h-3.5 w-3.5" /></button>}
            </div>
            {mine && m.id === lastMine?.id && (
              <span className="mr-1 mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                {seen ? <><CheckCheck className="h-3.5 w-3.5 text-brand-600" /> Đã xem</> : 'Đã gửi'}
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}

interface Pending { key: string; file: File; preview: string | null; id?: string; error?: string }

/** Ô soạn tin: chữ + đính kèm ảnh/PDF (chọn tệp, hoặc dán ảnh chụp màn hình). Enter để gửi, Shift+Enter xuống dòng. */
export function Composer({ onSend, placeholder = 'Nhập tin nhắn…' }: { onSend: (body: string, fileIds: string[]) => Promise<void>; placeholder?: string }) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<Pending[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), [files]);

  const add = (list: File[]) => {
    setError(null);
    const room = MAX_MESSAGE_FILES - files.length;
    if (list.length > room) setError(`Tối đa ${MAX_MESSAGE_FILES} tệp mỗi tin nhắn`);
    for (const file of list.slice(0, Math.max(0, room))) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      const item: Pending = { key, file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null };
      setFiles((fs) => [...fs, item]);
      // Tải lên ngay khi chọn để lúc bấm gửi không phải chờ
      uploadFile(file, 'CHAT')
        .then((r) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, id: r.id } : f))))
        .catch((e) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, error: (e as Error).message } : f))));
    }
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (pasted.length) { e.preventDefault(); add(pasted); }
  };

  const uploading = files.some((f) => !f.id && !f.error);
  const ready = files.filter((f) => f.id).map((f) => f.id!);
  const send = async () => {
    if (uploading || (!body.trim() && !ready.length)) return;
    setSending(true);
    setError(null);
    try {
      await onSend(body.trim(), ready);
      setBody('');
      setFiles([]);
    } catch (e) { setError((e as Error).message); } finally { setSending(false); }
  };

  return (
    <div className="space-y-2">
      {error && <Alert>{error}</Alert>}
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <div key={f.key} className={`relative h-16 w-16 overflow-hidden rounded-lg border ${f.error ? 'border-rose-300' : 'border-slate-200'} bg-slate-50`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {f.preview ? <img src={f.preview} alt="" className="h-full w-full object-cover" /> : <FileText className="m-auto mt-5 h-6 w-6 text-slate-400" />}
              {!f.id && !f.error && <span className="absolute inset-0 flex items-center justify-center bg-white/60"><Loader2 className="h-4 w-4 animate-spin" /></span>}
              {f.error && <span className="absolute inset-x-0 bottom-0 bg-rose-600 px-1 text-[9px] leading-tight text-white" title={f.error}>Lỗi</span>}
              <button type="button" onClick={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))} aria-label="Bỏ tệp"
                className="absolute right-0.5 top-0.5 rounded-full bg-slate-900/60 p-0.5 text-white"><X className="h-3 w-3" /></button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden
          onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <Button variant="ghost" onClick={() => input.current?.click()} aria-label="Đính kèm ảnh hoặc PDF" className="shrink-0 px-2.5"><Paperclip className="h-5 w-5" /></Button>
        <textarea className="input max-h-36 min-h-11 resize-none" rows={1} value={body} placeholder={placeholder} aria-label="Nội dung tin nhắn"
          onChange={(e) => setBody(e.target.value)} onPaste={onPaste}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        <Button onClick={send} loading={sending} disabled={uploading} aria-label="Gửi" className="shrink-0"><Send className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}
