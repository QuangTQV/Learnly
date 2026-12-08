'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { RequireAuth } from '../require-auth';
import { Button, Container, Field, Modal } from '../ui';

const items = [
  ['/admin', 'Tổng quan'],
  ['/admin/gia-su', 'Duyệt gia sư'],
  ['/admin/yeu-cau', 'Ghép lớp'],
  ['/admin/ho-tro', 'Hỗ trợ'],
  ['/admin/khieu-nai', 'Khiếu nại & kiểm duyệt'],
  ['/admin/thanh-toan', 'Thanh toán'],
  ['/admin/nguoi-dung', 'Người dùng'],
  ['/admin/thuat-toan', 'Thuật toán'],
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <RequireAuth role="ADMIN">
      <Container className="py-6">
        <div className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-200">
          {items.map(([href, label]) => {
            const active = href === '/admin' ? pathname === href : pathname.startsWith(href);
            return <Link key={href} href={href} className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${active ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</Link>;
          })}
        </div>
        {children}
      </Container>
    </RequireAuth>
  );
}

export function ReasonModal({ title, onClose, onSubmit }: { title: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-4">
        <Field label="Lý do (người dùng sẽ thấy)"><textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Button className="w-full" loading={pending} disabled={reason.trim().length < 5} onClick={async () => { setPending(true); await onSubmit(reason); setPending(false); }}>Xác nhận</Button>
      </div>
    </Modal>
  );
}

