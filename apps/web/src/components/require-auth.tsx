'use client';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect } from 'react';
import type { Me } from '@/lib/types';
import { useAuth } from './providers';
import { ButtonLink, Container, Spinner } from './ui';

/** Chặn trang cần đăng nhập (và vai trò, nếu có). */
export function RequireAuth({ role, children }: { role?: Me['roles'][number]; children: ReactNode }) {
  const { me, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !me) router.replace(`/dang-nhap?next=${encodeURIComponent(pathname)}`);
  }, [loading, me, router, pathname]);

  if (loading || !me) return <Spinner />;
  if (role && !me.roles.includes(role)) {
    return (
      <Container className="py-16 text-center">
        <p className="text-lg font-semibold">Trang này dành cho {role === 'TUTOR' ? 'gia sư' : role === 'ADMIN' ? 'quản trị viên' : 'phụ huynh/học viên'}.</p>
        {role === 'TUTOR' && (
          <div className="mt-4"><ButtonLink href="/tro-thanh-gia-su">Đăng ký làm gia sư</ButtonLink></div>
        )}
      </Container>
    );
  }
  return <>{children}</>;
}

/** Nhắc xác minh SĐT trước các thao tác quan trọng. */
export function PhoneVerifyGate({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const pathname = usePathname();
  if (me && !me.phoneVerified) {
    return (
      <div className="px-4 py-12"><div className="card mx-auto max-w-lg p-6 text-center">
        <p className="text-lg font-semibold">Xác minh số điện thoại để tiếp tục</p>
        <p className="mt-2 text-sm text-slate-500">Learnly xác minh số điện thoại của mọi tài khoản để bảo vệ phụ huynh, học sinh và gia sư.</p>
        <div className="mt-4"><ButtonLink href={`/xac-minh?next=${encodeURIComponent(pathname)}`}>Xác minh ngay</ButtonLink></div>
      </div></div>
    );
  }
  return <>{children}</>;
}
