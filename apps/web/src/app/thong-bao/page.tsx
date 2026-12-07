'use client';
import { Bell } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useLive } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Button, Container, Empty, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { timeAgo } from '@/lib/format';

interface N { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }

function List() {
  const router = useRouter();
  const { refreshCounts } = useLive();
  const { data, loading, reload } = useApi<{ items: N[]; unread: number }>('/notifications');
  useEffect(() => { refreshCounts(); }, [data, refreshCounts]);
  if (loading && !data) return <Spinner />;
  const open = async (n: N) => {
    if (!n.readAt) await post(`/notifications/${n.id}/read`).catch(() => undefined);
    if (n.link) router.push(n.link); else reload();
  };
  return (
    <Container className="max-w-3xl py-8">
      <PageHeader title="Thông báo" actions={data?.unread ? <Button variant="outline" size="sm" onClick={async () => { await post('/notifications/read-all'); reload(); }}>Đánh dấu đã đọc tất cả</Button> : null} />
      {!data?.items.length ? <Empty title="Chưa có thông báo" icon={<Bell className="h-10 w-10" />} /> : (
        <div className="card divide-y divide-slate-100">
          {data.items.map((n) => (
            <button key={n.id} onClick={() => open(n)} className={`flex w-full gap-3 px-4 py-3.5 text-left hover:bg-slate-50 ${n.readAt ? '' : 'bg-brand-50/50'}`}>
              <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-brand-600'}`} />
              <div className="flex-1">
                <p className={n.readAt ? 'font-medium' : 'font-semibold'}>{n.title}</p>
                <p className="text-sm text-slate-600">{n.body}</p>
                <p className="mt-0.5 text-xs text-slate-400">{timeAgo(n.createdAt)}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </Container>
  );
}

export default function Page() { return <RequireAuth><List /></RequireAuth>; }
