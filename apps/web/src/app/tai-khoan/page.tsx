'use client';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { useAuth } from '@/components/providers';
import { PushSettings } from '@/components/push';
import { Alert, Avatar, Button, ButtonLink, Container, Field, PageHeader } from '@/components/ui';
import { patch, uploadFile } from '@/lib/api';
import type { Me } from '@/lib/types';

function AccountForm() {
  const { me, setMe } = useAuth();
  const [fullName, setFullName] = useState(me!.fullName);
  const [email, setEmail] = useState(me!.email ?? '');
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  const save = async (data: Record<string, unknown>) => {
    setPending(true);
    setMsg(null);
    try {
      setMe(await patch<Me>('/auth/me', data));
      setMsg({ kind: 'success', text: 'Đã lưu' });
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); } finally { setPending(false); }
  };

  const onAvatar = async (f: File | undefined) => {
    if (!f) return;
    try { const up = await uploadFile(f, 'AVATAR'); await save({ avatarFileId: up.id }); } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
  };

  const m = me!;
  return (
    <Container className="max-w-2xl py-8">
      <PageHeader title="Tài khoản" />
      <div className="card space-y-5 p-6">
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <div className="flex items-center gap-4">
          <Avatar url={m.avatarUrl} name={m.fullName} size={72} />
          <label className="cursor-pointer text-sm font-semibold text-brand-700 hover:underline">
            Đổi ảnh đại diện
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => onAvatar(e.target.files?.[0])} />
          </label>
        </div>
        <Field label="Họ và tên"><input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
        <Field label="Email" hint="Không bắt buộc. Nhận thông báo quan trọng qua email (lịch học, lời mời, thanh toán)."><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Số điện thoại">
          <div className="flex items-center gap-3">
            <input className="input" disabled value={'0' + m.phone.replace(/^\+84/, '')} />
            {!m.phoneVerified && <ButtonLink href="/xac-minh?next=/tai-khoan" variant="secondary" size="sm">Xác minh</ButtonLink>}
          </div>
        </Field>
        <Button loading={pending} onClick={() => save({ fullName, email: email || null })}>Lưu thay đổi</Button>
      </div>

      <div className="card mt-6 space-y-3 p-6">
        <h2 className="font-semibold">Vai trò</h2>
        <p className="text-sm text-slate-600">Bạn có thể vừa là phụ huynh, vừa là gia sư trên cùng một tài khoản.</p>
        <div className="flex flex-wrap gap-2">
          {!m.roles.includes('TUTOR') && <Button variant="outline" onClick={() => save({ addRole: 'TUTOR' })}>Đăng ký làm gia sư</Button>}
          {!m.roles.includes('PARENT') && <Button variant="outline" onClick={() => save({ addRole: 'PARENT' })}>Tìm gia sư cho con</Button>}
          {!m.roles.includes('STUDENT') && <Button variant="outline" onClick={() => save({ addRole: 'STUDENT' })}>Tìm gia sư cho bản thân</Button>}
        </div>
      </div>
      <div className="mt-6 space-y-4">
        <PushSettings />
        <div className="card p-5 text-sm">
          <h2 className="font-semibold">Lịch học trên điện thoại</h2>
          <p className="mt-1 text-slate-600">Đồng bộ lịch Learnly với Google Calendar hoặc lịch iPhone.</p>
          <ButtonLink href="/lich" variant="outline" className="mt-3">Mở lịch</ButtonLink>
        </div>
      </div>
    </Container>
  );
}

export default function Page() {
  return <RequireAuth><AccountForm /></RequireAuth>;
}
