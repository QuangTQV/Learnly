'use client';
import { MessageCircle } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ChatMessage, Composer, MessageList } from '@/components/chat';
import { AdminShell } from '@/components/pages/admin-nav';
import { useAuth, useLive } from '@/components/providers';
import { Avatar, Badge, Empty, PageHeader, Spinner } from '@/components/ui';
import { api, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { timeAgo } from '@/lib/format';

interface Item {
  id: string; lastMessageAt: string; lastMessage: string | null; needsReply: boolean;
  user: { id: string; fullName: string; phone: string; avatarUrl: string | null; roles: string[] } | null;
}
type StaffMessage = ChatMessage & { senderName: string | null };

const ROLE: Record<string, string> = { TUTOR: 'Gia sư', PARENT: 'Phụ huynh', STUDENT: 'Học viên', ADMIN: 'Admin' };

function Thread({ item, onSent }: { item: Item; onSent: () => void }) {
  const { me } = useAuth();
  const { onMessage } = useLive();
  const [messages, setMessages] = useState<StaffMessage[]>([]);
  const bottom = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => setMessages(await api<StaffMessage[]>(`/admin/support/${item.id}/messages`)), [item.id]);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  useEffect(() => onMessage((p) => { if (p.conversationId === item.id) load(); }), [onMessage, item.id, load]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);
  const ownerId = item.user?.id;
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 px-4 py-3">
        <p className="font-semibold">{item.user?.fullName ?? 'Người dùng đã xóa'}</p>
        {item.user && <p className="text-xs text-slate-500">{item.user.phone} · {item.user.roles.map((r) => ROLE[r] ?? r).join(', ')}</p>}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4">
        {/* Phía admin: tin của đội hỗ trợ (bất kỳ admin nào) nằm bên phải, kèm tên người trả lời */}
        <MessageList
          messages={messages.map((m) => (m.senderId && m.senderId !== ownerId ? { ...m, senderId: me?.id ?? m.senderId } : m))}
          meId={me?.id}
          nameOf={() => item.user?.fullName ?? null}
        />
        <div ref={bottom} />
      </div>
      <div className="border-t border-slate-200 bg-white p-3">
        <Composer placeholder="Trả lời với tư cách Hỗ trợ Learnly…" onSend={async (body, fileIds) => {
          await post(`/admin/support/${item.id}/messages`, { body, fileIds });
          await load();
          onSent();
        }} />
      </div>
    </div>
  );
}

function SupportInbox() {
  const params = useSearchParams();
  const router = useRouter();
  const { onMessage } = useLive();
  const { data, loading, reload } = useApi<Item[]>('/admin/support');
  useEffect(() => onMessage(() => reload()), [onMessage, reload]);
  useEffect(() => { const t = setInterval(reload, 30_000); return () => clearInterval(t); }, [reload]);
  const selected = data?.find((c) => c.id === params.get('c')) ?? null;
  const waiting = data?.filter((c) => c.needsReply).length ?? 0;

  return (
    <>
      <PageHeader title="Hỗ trợ người dùng" subtitle={waiting ? `${waiting} cuộc trò chuyện đang chờ trả lời` : 'Không có cuộc nào đang chờ trả lời'} />
      {loading && !data ? <Spinner /> : !data?.length ? (
        <Empty title="Chưa có ai nhắn cho Learnly" icon={<MessageCircle className="h-10 w-10" />}>Người dùng mở chat từ menu tài khoản hoặc trang Tin nhắn.</Empty>
      ) : (
        <div className="card grid h-[calc(100dvh-14rem)] min-h-[420px] overflow-hidden md:grid-cols-[320px_1fr]">
          <div className={`overflow-y-auto border-r border-slate-200 ${selected ? 'hidden md:block' : ''}`}>
            {data.map((c) => (
              <button key={c.id} onClick={() => router.replace(`/admin/ho-tro?c=${c.id}`)}
                className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${c.id === selected?.id ? 'bg-brand-50' : ''}`}>
                <Avatar url={c.user?.avatarUrl ?? null} name={c.user?.fullName ?? '?'} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className={`truncate ${c.needsReply ? 'font-bold' : 'font-medium'}`}>{c.user?.fullName}</p>
                    <span className="shrink-0 text-xs text-slate-400">{timeAgo(c.lastMessageAt)}</span>
                  </div>
                  <p className="truncate text-sm text-slate-500">{c.lastMessage}</p>
                </div>
                {c.needsReply && <Badge color="amber">Chờ trả lời</Badge>}
              </button>
            ))}
          </div>
          <div className={`${selected ? '' : 'hidden md:flex'} min-h-0 flex-col`}>
            {selected ? <Thread item={selected} onSent={reload} /> : <div className="flex h-full items-center justify-center text-slate-400">Chọn một cuộc trò chuyện</div>}
          </div>
        </div>
      )}
    </>
  );
}

export default function Page() {
  return <AdminShell><Suspense fallback={<Spinner />}><SupportInbox /></Suspense></AdminShell>;
}
