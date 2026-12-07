'use client';
import { BookOpen, GraduationCap, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { post } from '@/lib/api';
import type { Me } from '@/lib/types';
import { useAuth } from '../providers';
import { Alert, Button, Field } from '../ui';

export function homeFor(me: Me) {
  if (me.roles.includes('ADMIN')) return '/admin';
  if (me.roles.includes('TUTOR')) return '/gia-su-panel';
  return '/phu-huynh';
}

function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export function LoginForm() {
  const { setMe } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const me = await post<Me>('/auth/login', { phone, password });
      setMe(me);
      router.push(safeNext(params.get('next')) ?? homeFor(me));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Alert>{error}</Alert>
      <Field label="Số điện thoại"><input className="input" inputMode="tel" autoComplete="tel" placeholder="0912 345 678" value={phone} onChange={(e) => setPhone(e.target.value)} required /></Field>
      <Field label="Mật khẩu"><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
      <div className="flex justify-end text-sm"><Link href="/quen-mat-khau" className="link">Quên mật khẩu?</Link></div>
      <Button type="submit" loading={pending} className="w-full" size="lg">Đăng nhập</Button>
      <p className="text-center text-sm text-slate-600">Chưa có tài khoản? <Link className="link" href={`/dang-ky${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`}>Đăng ký</Link></p>
    </form>
  );
}

const ROLES = [
  { value: 'PARENT', icon: Users, title: 'Phụ huynh', desc: 'Tìm gia sư cho con' },
  { value: 'STUDENT', icon: BookOpen, title: 'Học viên', desc: 'Tìm gia sư cho bản thân' },
  { value: 'TUTOR', icon: GraduationCap, title: 'Gia sư', desc: 'Nhận lớp dạy' },
] as const;

export function RegisterForm() {
  const { setMe } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [role, setRole] = useState<string>(params.get('role') ?? 'PARENT');
  const [form, setForm] = useState({ fullName: '', phone: '', password: '', acceptTerms: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const me = await post<Me>('/auth/register', { ...form, role });
      setMe(me);
      const next = safeNext(params.get('next')) ?? homeFor(me);
      router.push(`/xac-minh?next=${encodeURIComponent(next)}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {ROLES.map((r) => (
          <button type="button" key={r.value} aria-pressed={role === r.value} onClick={() => setRole(r.value)}
            className={`rounded-xl border p-3 text-center transition ${role === r.value ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-100' : 'border-slate-200 hover:border-slate-300'}`}>
            <r.icon className={`mx-auto h-6 w-6 ${role === r.value ? 'text-brand-700' : 'text-slate-400'}`} />
            <p className="mt-1 text-sm font-semibold">{r.title}</p>
            <p className="text-[11px] leading-tight text-slate-500">{r.desc}</p>
          </button>
        ))}
      </div>
      <Alert>{error}</Alert>
      <Field label="Họ và tên"><input className="input" autoComplete="name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required /></Field>
      <Field label="Số điện thoại" hint="Dùng để đăng nhập và xác minh tài khoản. Không hiển thị công khai."><input className="input" inputMode="tel" autoComplete="tel" placeholder="0912 345 678" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required /></Field>
      <Field label="Mật khẩu" hint="Tối thiểu 8 ký tự"><input className="input" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} /></Field>
      <label className="flex items-start gap-2 text-sm text-slate-600">
        <input type="checkbox" className="mt-1" checked={form.acceptTerms} onChange={(e) => setForm({ ...form, acceptTerms: e.target.checked })} />
        <span>Tôi đồng ý với <Link href="/dieu-khoan" className="link" target="_blank">Điều khoản sử dụng</Link> và <Link href="/chinh-sach-bao-mat" className="link" target="_blank">Chính sách bảo vệ dữ liệu cá nhân</Link>.</span>
      </label>
      <Button type="submit" loading={pending} disabled={!form.acceptTerms} className="w-full" size="lg">Tạo tài khoản</Button>
      <p className="text-center text-sm text-slate-600">Đã có tài khoản? <Link className="link" href="/dang-nhap">Đăng nhập</Link></p>
    </form>
  );
}

export function VerifyPhoneForm() {
  const { me, setMe, loading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const next = safeNext(params.get('next'));

  useEffect(() => {
    if (!loading && !me) router.replace('/dang-nhap');
    if (me?.phoneVerified) router.replace(next ?? homeFor(me));
  }, [me, loading, router, next]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const resend = async () => {
    if (!me) return;
    setError(null);
    try {
      await post('/auth/otp/send', { phone: me.phone, purpose: 'VERIFY_PHONE' });
      setInfo('Đã gửi mã mới.');
      setCooldown(60);
    } catch (e) { setError((e as Error).message); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const updated = await post<Me>('/auth/verify-phone', { code });
      setMe(updated);
      router.push(next ?? homeFor(updated));
    } catch (err) { setError((err as Error).message); } finally { setPending(false); }
  };

  if (!me) return null;
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-slate-600">Learnly đã gửi mã 6 số tới <b>{'0' + me.phone.replace(/^\+84/, '')}</b>. Mã có hiệu lực 5 phút.</p>
      <Alert>{error}</Alert>
      <Alert kind="success">{info}</Alert>
      <input className="input text-center text-2xl tracking-[0.5em]" inputMode="numeric" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="••••••" />
      <Button type="submit" loading={pending} disabled={code.length !== 6} className="w-full" size="lg">Xác minh</Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="link disabled:text-slate-400 disabled:no-underline" disabled={cooldown > 0} onClick={resend}>{cooldown > 0 ? `Gửi lại sau ${cooldown}s` : 'Gửi lại mã'}</button>
        <Link href={next ?? homeFor(me)} className="text-slate-500 hover:underline">Để sau</Link>
      </div>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true); setError(null);
    try { await post('/auth/otp/send', { phone, purpose: 'RESET_PASSWORD' }); setStep(2); } catch (err) { setError((err as Error).message); } finally { setPending(false); }
  };
  const reset = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true); setError(null);
    try { await post('/auth/reset-password', { phone, code, newPassword: password }); router.push('/dang-nhap'); } catch (err) { setError((err as Error).message); } finally { setPending(false); }
  };

  return step === 1 ? (
    <form onSubmit={send} className="space-y-4">
      <Alert>{error}</Alert>
      <Field label="Số điện thoại đã đăng ký"><input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required /></Field>
      <Button type="submit" loading={pending} className="w-full" size="lg">Gửi mã xác thực</Button>
    </form>
  ) : (
    <form onSubmit={reset} className="space-y-4">
      <Alert kind="info">Nếu số điện thoại đã đăng ký, bạn sẽ nhận được mã trong giây lát.</Alert>
      <Alert>{error}</Alert>
      <Field label="Mã xác thực"><input className="input tracking-widest" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required /></Field>
      <Field label="Mật khẩu mới" hint="Tối thiểu 8 ký tự. Mọi thiết bị khác sẽ bị đăng xuất."><input className="input" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
      <Button type="submit" loading={pending} className="w-full" size="lg">Đặt lại mật khẩu</Button>
    </form>
  );
}
