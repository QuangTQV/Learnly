'use client';
import { Bell, BookOpen, Briefcase, CalendarDays, GraduationCap, Home, LifeBuoy, LogOut, Menu, MessageCircle, Search, Shield, User, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth, useLive } from './providers';
import { Avatar, ButtonLink } from './ui';

function NavLink({ href, children, onClick }: { href: string; children: React.ReactNode; onClick?: () => void }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== '/' && pathname.startsWith(href));
  return (
    <Link href={href} onClick={onClick}
      className={`rounded-lg px-3 py-2 text-[15px] font-medium transition ${active ? 'text-brand-700' : 'text-slate-600 hover:text-slate-900'}`}>
      {children}
    </Link>
  );
}

export function Header() {
  const { me, logout } = useAuth();
  const { unreadMessages, unreadNotifications } = useLive();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const pathname = usePathname();
  useEffect(() => { setOpen(false); setMenu(false); }, [pathname]);

  const isTutor = me?.roles.includes('TUTOR');
  const isParent = me?.roles.some((r) => r === 'PARENT' || r === 'STUDENT');
  const isAdmin = me?.roles.includes('ADMIN');
  const hasBottomNav = !!me && (isTutor || isParent);

  const links = (
    <>
      <NavLink href="/gia-su">Tìm gia sư</NavLink>
      {(!me || isParent) && <NavLink href="/phu-huynh/dang-yeu-cau">Đăng yêu cầu</NavLink>}
      {me && <NavLink href="/lop-hoc">Lớp học</NavLink>}
      {me && <NavLink href="/lich">Lịch</NavLink>}
      {isParent && <NavLink href="/phu-huynh">Phụ huynh</NavLink>}
      {isTutor && <NavLink href="/gia-su-panel">Góc gia sư</NavLink>}
      {!me && <NavLink href="/tro-thanh-gia-su">Trở thành gia sư</NavLink>}
      {isAdmin && <NavLink href="/admin">Quản trị</NavLink>}
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-brand-800">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-700 text-white"><GraduationCap className="h-5 w-5" /></span>
          Learnly
        </Link>
        <nav className="ml-4 hidden items-center gap-1 md:flex">{links}</nav>
        <div className="ml-auto flex items-center gap-1">
          {me ? (
            <>
              <Link href="/tin-nhan" className={`relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 ${hasBottomNav ? 'hidden md:block' : ''}`} aria-label="Tin nhắn">
                <MessageCircle className="h-5 w-5" />
                {unreadMessages > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-rose-500 px-1 text-center text-[11px] font-bold text-white">{unreadMessages}</span>}
              </Link>
              <Link href="/thong-bao" className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Thông báo">
                <Bell className="h-5 w-5" />
                {unreadNotifications > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-rose-500 px-1 text-center text-[11px] font-bold text-white">{unreadNotifications}</span>}
              </Link>
              <div className="relative">
                <button onClick={() => setMenu(!menu)} className="ml-1 rounded-full" aria-label="Tài khoản">
                  <Avatar url={me.avatarUrl} name={me.fullName} size={36} />
                </button>
                {menu && (
                  <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    <div className="border-b border-slate-100 px-4 py-3">
                      <p className="truncate font-semibold">{me.fullName}</p>
                      <p className="text-xs text-slate-500">{me.phoneVerified ? 'Đã xác minh SĐT' : 'Chưa xác minh SĐT'}</p>
                    </div>
                    <Link href="/tai-khoan" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-slate-50"><User className="h-4 w-4" /> Tài khoản</Link>
                    <Link href="/tin-nhan?ho-tro=1" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-slate-50"><LifeBuoy className="h-4 w-4" /> Chat với Learnly</Link>
                    {isAdmin && <Link href="/admin" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-slate-50"><Shield className="h-4 w-4" /> Quản trị</Link>}
                    <button onClick={logout} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-rose-600 hover:bg-slate-50"><LogOut className="h-4 w-4" /> Đăng xuất</button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="hidden items-center gap-2 sm:flex">
              <ButtonLink href="/dang-nhap" variant="ghost">Đăng nhập</ButtonLink>
              <ButtonLink href="/dang-ky">Đăng ký</ButtonLink>
            </div>
          )}
          <button className="rounded-lg p-2 text-slate-600 md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="flex flex-col border-t border-slate-100 bg-white px-4 py-3 md:hidden">
          {links}
          {!me && (
            <div className="mt-2 flex gap-2">
              <ButtonLink href="/dang-nhap" variant="outline" className="flex-1">Đăng nhập</ButtonLink>
              <ButtonLink href="/dang-ky" className="flex-1">Đăng ký</ButtonLink>
            </div>
          )}
        </nav>
      )}
    </header>
  );
}

function TabLink({ href, icon: Icon, label, badge, match }: { href: string; icon: typeof Home; label: string; badge?: number; match?: (p: string) => boolean }) {
  const pathname = usePathname();
  const active = match ? match(pathname) : pathname === href || pathname.startsWith(href + '/');
  return (
    <Link href={href} aria-current={active ? 'page' : undefined}
      className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-xs font-medium ${active ? 'text-brand-700' : 'text-slate-500'}`}>
      <span className="relative">
        <Icon className={`h-[22px] w-[22px] ${active ? 'stroke-[2.4]' : ''}`} />
        {!!badge && <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[10px] font-bold leading-4 text-white">{badge > 9 ? '9+' : badge}</span>}
      </span>
      {label}
    </Link>
  );
}

/** Thanh điều hướng kiểu ứng dụng cho điện thoại — chỉ khi đã đăng nhập. */
export function BottomNav() {
  const { me } = useAuth();
  const { unreadMessages } = useLive();
  const isTutor = !!me?.roles.includes('TUTOR');
  const isParent = !!me?.roles.some((r) => r === 'PARENT' || r === 'STUDENT');
  const show = !!me && (isTutor || isParent);
  useEffect(() => {
    if (show) document.body.dataset.bnav = '1';
    else delete document.body.dataset.bnav;
    return () => { delete document.body.dataset.bnav; };
  }, [show]);
  if (!show) return null;
  const home = isTutor ? '/gia-su-panel' : '/phu-huynh';
  return (
    <nav aria-label="Điều hướng chính"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <TabLink href={home} icon={Home} label="Trang chủ" match={(p) => p === home} />
      {isTutor
        ? <TabLink href="/gia-su-panel/lop-moi" icon={Briefcase} label="Tìm lớp" />
        : <TabLink href="/gia-su" icon={Search} label="Tìm gia sư" match={(p) => p === '/gia-su' || p.startsWith('/tim-gia-su')} />}
      <TabLink href="/lop-hoc" icon={BookOpen} label="Lớp học" />
      <TabLink href="/lich" icon={CalendarDays} label="Lịch" />
      <TabLink href="/tin-nhan" icon={MessageCircle} label="Tin nhắn" badge={unreadMessages} />
    </nav>
  );
}

export function Footer() {
  const { me } = useAuth();
  return (
    <footer className={`mt-20 border-t border-slate-200 bg-white ${me ? 'hidden md:block' : ''}`}>
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm text-slate-600 sm:grid-cols-3 sm:px-6">
        <div>
          <p className="text-lg font-extrabold text-brand-800">Learnly</p>
          <p className="mt-2">Kết nối học sinh với gia sư đã được xác minh. Học thử trước, chỉ học tiếp khi phù hợp.</p>
        </div>
        <div className="flex flex-col gap-2">
          <Link href="/gia-su" className="hover:text-slate-900">Tìm gia sư</Link>
          <Link href="/phu-huynh/dang-yeu-cau" className="hover:text-slate-900">Đăng yêu cầu tìm gia sư</Link>
          <Link href="/tro-thanh-gia-su" className="hover:text-slate-900">Trở thành gia sư</Link>
          <Link href="/tim-gia-su/toan" className="hover:text-slate-900">Gia sư Toán</Link>
          <Link href="/tim-gia-su/tieng-anh" className="hover:text-slate-900">Gia sư Tiếng Anh</Link>
        </div>
        <div className="flex flex-col gap-2">
          <Link href="/dieu-khoan" className="hover:text-slate-900">Điều khoản sử dụng</Link>
          <Link href="/chinh-sach-bao-mat" className="hover:text-slate-900">Chính sách bảo vệ dữ liệu</Link>
          <p className="text-slate-400">© {new Date().getFullYear()} Learnly</p>
        </div>
      </div>
    </footer>
  );
}
