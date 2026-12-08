'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

// "Lớp đang dạy" và "Lịch dạy" đã có trên thanh điều hướng chính, không lặp lại ở đây.
const items = [
  ['/gia-su-panel', 'Tổng quan'],
  ['/gia-su-panel/lop-moi', 'Tìm lớp'],
  ['/gia-su-panel/ung-tuyen', 'Lời mời & ứng tuyển'],
  ['/gia-su-panel/moi-hoc-sinh', 'Mời học sinh'],
  ['/gia-su-panel/hoc-phi', 'Học phí'],
  ['/gia-su-panel/tro-ly-ai', '✨ Trợ lý AI'],
  ['/gia-su-panel/ho-so', 'Hồ sơ'],
  ['/gia-su-panel/thanh-toan', 'Phí kết nối'],
];

export function TutorNav() {
  const pathname = usePathname();
  const active = useRef<HTMLAnchorElement>(null);
  // Trên điện thoại thanh cuộn ngang: đưa mục đang mở vào tầm nhìn.
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [pathname]);
  return (
    <nav aria-label="Góc gia sư" className="relative mb-6 border-b border-slate-200">
      <div className="no-scrollbar flex gap-1 overflow-x-auto pr-8">
        {items.map(([href, label]) => {
          const on = pathname === href;
          return (
            <Link key={href} href={href} ref={on ? active : undefined} aria-current={on ? 'page' : undefined}
              className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${on ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</Link>
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-slate-50 md:hidden" aria-hidden />
    </nav>
  );
}
