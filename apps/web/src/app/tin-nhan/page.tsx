'use client';
import { ArrowLeft, LifeBuoy, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useAuth, useLive } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { ChatMessage, Composer, MessageList } from '@/components/chat';
import { Alert, Avatar, Button, Container, Empty, Spinner } from '@/components/ui';
import { api, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { timeAgo } from '@/lib/format';

interface Conv { id: string; kind: string; lastMessageAt: string; lastMessage: string | null; unread: number; other: { id: string; fullName: string; avatarUrl: string | null } | null; context: string | null; applicationId: string | null; engagementId: string | null }
function Thread({ conv, onBack }: { conv: Conv; onBack: () => void }) {
  const { me } = useAuth();
  const { onMessage, refreshCounts } = useLive();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const support = conv.kind === 'SUPPORT';

  const load = useCallback(async () => {
    const [items, state] = await Promise.all([
      api<ChatMessage[]>(`/conversations/${conv.id}/messages`),
      api<{ othersLastReadAt: string | null }>(`/conversations/${conv.id}/read-state`).catch(() => ({ othersLastReadAt: null })),
    ]);
    setMessages(items);
    setReadAt(state.othersLastReadAt);
    await post(`/conversations/${conv.id}/read`).catch(() => undefined);
    refreshCounts();
  }, [conv.id, refreshCounts]);

  useEffect(() => { load(); setWarning(null); }, [load]);
  useEffect(() => onMessage((p) => { if (p.conversationId === conv.id) load(); }), [onMessage, conv.id, load]);
  // Dự phòng khi socket không kết nối được
  useEffect(() => { const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  const send = async (body: string, fileIds: string[]) => {
    const res = await post<{ message: ChatMessage; warning: string | null }>(`/conversations/${conv.id}/messages`, { body, fileIds });
    setMessages((m) => (m.some((x) => x.id === res.message.id) ? m : [...m, res.message]));
    setWarning(res.warning);
  };

  const report = async (m: ChatMessage) => {
    const reason = prompt('Lý do báo cáo tin nhắn này?');
    if (!reason) return;
    try { await post('/reports', { targetType: 'MESSAGE', targetId: m.id, reason }); alert('Đã gửi báo cáo. Learnly sẽ xem xét sớm.'); } catch (e) { alert((e as Error).message); }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <button onClick={onBack} className="md:hidden" aria-label="Quay lại"><ArrowLeft className="h-5 w-5" /></button>
        {support
          ? <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-700 text-white"><LifeBuoy className="h-5 w-5" /></span>
          : <Avatar url={conv.other?.avatarUrl ?? null} name={conv.other?.fullName ?? 'Learnly'} size={40} />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{conv.other?.fullName ?? 'Learnly'}</p>
          {support ? <p className="truncate text-xs text-slate-500">Đội ngũ Learnly · trả lời trong giờ hành chính</p>
            : conv.context && <p className="truncate text-xs text-slate-500">{conv.context}</p>}
        </div>
        {conv.engagementId && <Link href={`/lop-hoc/${conv.engagementId}`} className="link text-sm">Xem lớp học</Link>}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4">
        <MessageList messages={messages} meId={me?.id} othersLastReadAt={readAt} onReport={support ? undefined : report}
          nameOf={support ? () => 'Hỗ trợ Learnly' : undefined} />
        <div ref={bottom} />
      </div>
      <div className="space-y-2 border-t border-slate-200 bg-white p-3">
        {warning && <Alert kind="warning">{warning}</Alert>}
        <Composer onSend={send} placeholder={support ? 'Mô tả vấn đề bạn gặp…' : 'Nhập tin nhắn…'} />
      </div>
    </div>
  );
}

/** Mở cuộc trò chuyện với đội ngũ Learnly rồi chuyển tới đó. */
function SupportButton({ onOpened, variant = 'outline' }: { onOpened: (id: string) => void; variant?: 'outline' | 'primary' }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button variant={variant} size="sm" loading={busy} onClick={async () => {
      setBusy(true);
      try { onOpened((await post<{ id: string }>('/conversations/support')).id); } finally { setBusy(false); }
    }}><LifeBuoy className="h-4 w-4" /> Chat với Learnly</Button>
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
  const openSupport = async (id: string) => { await reload(); router.replace(`/tin-nhan?c=${id}`); };
  // Liên kết /tin-nhan?ho-tro=1 (từ menu tài khoản, trang lớp…) mở thẳng chat hỗ trợ
  const wantsSupport = params.get('ho-tro') === '1';
  useEffect(() => {
    if (!wantsSupport) return;
    post<{ id: string }>('/conversations/support').then((r) => openSupport(r.id)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsSupport]);

  if (loading && !data) return <Spinner />;
  if (!data?.length) {
    return (
      <Container className="max-w-3xl py-10">
        <Empty title="Chưa có tin nhắn" icon={<MessageCircle className="h-10 w-10" />}>
          Cuộc trò chuyện được mở khi phụ huynh mời gia sư, gia sư nhận lời hoặc khi bạn vào một lớp học. Cần giúp gì? Nhắn cho Learnly.
          <div className="mt-4"><SupportButton variant="primary" onOpened={openSupport} /></div>
        </Empty>
      </Container>
    );
  }
  return (
    <Container className="py-6">
      <div className="card grid h-[calc(100dvh-8rem-var(--bnav,0px))] overflow-hidden md:grid-cols-[320px_1fr]">
        <div className={`overflow-y-auto border-r border-slate-200 ${selected ? 'hidden md:block' : ''}`}>
          {!data.some((c) => c.kind === 'SUPPORT') && (
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-sm text-slate-600">
              Cần giúp gì? <SupportButton onOpened={openSupport} />
            </div>
          )}
          {data.map((c) => (
            <button key={c.id} onClick={() => router.replace(`/tin-nhan?c=${c.id}`)}
              className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${c.id === selectedId ? 'bg-brand-50' : ''}`}>
              {c.kind === 'SUPPORT'
                ? <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white"><LifeBuoy className="h-5 w-5" /></span>
                : <Avatar url={c.other?.avatarUrl ?? null} name={c.other?.fullName ?? '?'} size={44} />}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className={`truncate ${c.unread ? 'font-bold' : 'font-medium'}`}>{c.other?.fullName}</p>
                  <span className="shrink-0 text-xs text-slate-400">{timeAgo(c.lastMessageAt)}</span>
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
