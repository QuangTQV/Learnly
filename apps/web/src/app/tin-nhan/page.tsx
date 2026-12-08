'use client';
import { PREPAYMENT_WARNING } from '@learnly/shared';
import { ArrowLeft, Flag, MessageCircle, Send } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useAuth, useLive } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Avatar, Button, Container, Empty, Spinner } from '@/components/ui';
import { api, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDateTime, timeAgo } from '@/lib/format';

interface Conv { id: string; kind: string; lastMessageAt: string; lastMessage: string | null; unread: number; other: { id: string; fullName: string; avatarUrl: string | null } | null; context: string | null; applicationId: string | null; engagementId: string | null }
interface Msg { id: string; senderId: string | null; body: string; flags: string[]; createdAt: string }

function Thread({ conv, onBack }: { conv: Conv; onBack: () => void }) {
  const { me } = useAuth();
  const { onMessage, refreshCounts } = useLive();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [body, setBody] = useState('');
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const items = await api<Msg[]>(`/conversations/${conv.id}/messages`);
    setMessages(items);
    await post(`/conversations/${conv.id}/read`).catch(() => undefined);
    refreshCounts();
  }, [conv.id, refreshCounts]);

  useEffect(() => { load(); setWarning(null); setError(null); }, [load]);
  useEffect(() => onMessage((p) => { if (p.conversationId === conv.id) load(); }), [onMessage, conv.id, load]);
  // Dự phòng khi socket không kết nối được
  useEffect(() => { const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  const send = async () => {
    if (!body.trim()) return;
    setSending(true);
    setError(null);
    try {
      const res = await post<{ message: Msg; warning: string | null }>(`/conversations/${conv.id}/messages`, { body });
      setMessages((m) => (m.some((x) => x.id === res.message.id) ? m : [...m, res.message]));
      setWarning(res.warning);
      setBody('');
    } catch (e) { setError((e as Error).message); } finally { setSending(false); }
  };

  const report = async (m: Msg) => {
    const reason = prompt('Lý do báo cáo tin nhắn này?');
    if (!reason) return;
    try { await post('/reports', { targetType: 'MESSAGE', targetId: m.id, reason }); alert('Đã gửi báo cáo. Learnly sẽ xem xét sớm.'); } catch (e) { alert((e as Error).message); }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <button onClick={onBack} className="md:hidden" aria-label="Quay lại"><ArrowLeft className="h-5 w-5" /></button>
        <Avatar url={conv.other?.avatarUrl ?? null} name={conv.other?.fullName ?? 'Learnly'} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{conv.other?.fullName ?? 'Learnly'}</p>
          {conv.context && <p className="truncate text-xs text-slate-500">{conv.context}</p>}
        </div>
        {conv.engagementId && <Link href={`/lop-hoc/${conv.engagementId}`} className="link text-sm">Xem lớp học</Link>}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4">
        {messages.map((m) => {
          if (!m.senderId) return <div key={m.id} className="mx-auto max-w-md rounded-xl bg-white px-3 py-2 text-center text-xs whitespace-pre-line text-slate-500 shadow-sm">{m.body}</div>;
          const mine = m.senderId === me?.id;
          return (
            <div key={m.id} className={`group flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${mine ? 'bg-brand-700 text-white' : 'bg-white shadow-sm'}`}>
                <p className="whitespace-pre-line break-words">{m.body}</p>
                <p className={`mt-0.5 text-[11px] ${mine ? 'text-brand-100' : 'text-slate-400'}`}>{formatDateTime(m.createdAt)}</p>
                {m.flags.includes('prepayment_request') && (
                  <p role="alert" className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">⚠️ {PREPAYMENT_WARNING}</p>
                )}
              </div>
              {!mine && <button onClick={() => report(m)} className="ml-1 self-center p-1 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-500" aria-label="Báo cáo"><Flag className="h-3.5 w-3.5" /></button>}
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <div className="space-y-2 border-t border-slate-200 bg-white p-3">
        {warning && <Alert kind="warning">{warning}</Alert>}
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-2">
          <textarea className="input min-h-11 resize-none" rows={1} value={body} placeholder="Nhập tin nhắn…" onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <Button onClick={send} loading={sending} aria-label="Gửi"><Send className="h-4 w-4" /></Button>
        </div>
      </div>
    </div>
  );
}

function Inbox() {
  const params = useSearchParams();
  const router = useRouter();
  const { onMessage } = useLive();
  const { data, loading, reload } = useApi<Conv[]>('/conversations');
  const selectedId = params.get('c');
  const selected = data?.find((c) => c.id === selectedId) ?? null;
  useEffect(() => onMessage(() => reload()), [onMessage, reload]);

  if (loading && !data) return <Spinner />;
  if (!data?.length) {
    return (
      <Container className="max-w-3xl py-10">
        <Empty title="Chưa có tin nhắn" icon={<MessageCircle className="h-10 w-10" />}>Cuộc trò chuyện được mở khi phụ huynh mời gia sư hoặc gia sư ứng tuyển một yêu cầu.</Empty>
      </Container>
    );
  }
  return (
    <Container className="py-6">
      <div className="card grid h-[calc(100dvh-8rem-var(--bnav,0px))] overflow-hidden md:grid-cols-[320px_1fr]">
        <div className={`overflow-y-auto border-r border-slate-200 ${selected ? 'hidden md:block' : ''}`}>
          {data.map((c) => (
            <button key={c.id} onClick={() => router.replace(`/tin-nhan?c=${c.id}`)}
              className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${c.id === selectedId ? 'bg-brand-50' : ''}`}>
              <Avatar url={c.other?.avatarUrl ?? null} name={c.other?.fullName ?? '?'} size={44} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className={`truncate ${c.unread ? 'font-bold' : 'font-medium'}`}>{c.other?.fullName}</p>
                  <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(c.lastMessageAt)}</span>
                </div>
                {c.context && <p className="truncate text-xs text-brand-700">{c.context}</p>}
                <p className={`truncate text-sm ${c.unread ? 'text-slate-800' : 'text-slate-500'}`}>{c.lastMessage}</p>
              </div>
              {c.unread > 0 && <span className="rounded-full bg-rose-500 px-1.5 text-xs font-bold text-white">{c.unread}</span>}
            </button>
          ))}
        </div>
        <div className={`${selected ? '' : 'hidden md:flex'} min-h-0 flex-col`}>
          {selected ? <Thread conv={selected} onBack={() => router.replace('/tin-nhan')} /> : <div className="flex h-full items-center justify-center text-slate-400">Chọn một cuộc trò chuyện</div>}
        </div>
      </div>
    </Container>
  );
}

export default function Page() {
  return <RequireAuth><Suspense fallback={<Spinner />}><Inbox /></Suspense></RequireAuth>;
}
