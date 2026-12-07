'use client';
import { useState } from 'react';
import { AdminShell, ReasonModal } from '@/components/pages/admin-nav';
import { Alert, Badge, Button, Empty, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDate } from '@/lib/format';

interface U { id: string; fullName: string; phone: string; email: string | null; status: string; lockReason: string | null; createdAt: string; lastLoginAt: string | null; phoneVerifiedAt: string | null; roles: { role: string }[] }

function Users() {
  const [q, setQ] = useState('');
  const { data, loading, reload } = useApi<U[]>(`/admin/users?q=${encodeURIComponent(q)}`);
  const [locking, setLocking] = useState<U | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Người dùng" actions={<input className="input !w-64" placeholder="Tìm tên hoặc SĐT" value={q} onChange={(e) => setQ(e.target.value)} />} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {loading && !data ? <Spinner /> : !data?.length ? <Empty title="Không tìm thấy" /> : (
        <div className="card divide-y divide-slate-100">
          {data.map((u) => (
            <div key={u.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">{u.fullName} <span className="font-normal text-slate-500">· {'0' + u.phone.replace(/^\+84/, '')}{u.email ? ` · ${u.email}` : ''}</span></p>
                <p className="text-sm text-slate-500">Tham gia {formatDate(u.createdAt)}{u.lastLoginAt ? ` · đăng nhập ${formatDate(u.lastLoginAt)}` : ''}{u.lockReason ? ` · Khóa: ${u.lockReason}` : ''}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {u.roles.map((r) => <Badge key={r.role} color="brand">{r.role}</Badge>)}
                {!u.phoneVerifiedAt && <Badge color="amber">Chưa xác minh SĐT</Badge>}
                {u.status === 'ACTIVE'
                  ? <Button size="sm" variant="outline" onClick={() => setLocking(u)}>Khóa</Button>
                  : <Button size="sm" onClick={async () => { try { await post(`/admin/users/${u.id}/unlock`, {}); reload(); } catch (e) { setError((e as Error).message); } }}>Mở khóa</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {locking && <ReasonModal title={`Khóa tài khoản ${locking.fullName}`} onClose={() => setLocking(null)} onSubmit={async (reason) => { try { await post(`/admin/users/${locking.id}/lock`, { reason }); setLocking(null); reload(); } catch (e) { setError((e as Error).message); } }} />}
    </>
  );
}

export default function Page() { return <AdminShell><Users /></AdminShell>; }
