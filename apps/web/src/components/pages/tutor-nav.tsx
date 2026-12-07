'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const items = [
  ['/gia-su-panel', 'Tổng quan'],
  ['/gia-su-panel/lop-moi', 'Lớp phù hợp'],
  ['/gia-su-panel/ung-tuyen', 'Lời mời & ứng tuyển'],
  ['/lop-hoc', 'Lớp đang dạy'],
  ['/gia-su-panel/tro-ly-ai', '✨ Trợ lý AI'],
  ['/gia-su-panel/ho-so', 'Hồ sơ'],
  ['/gia-su-panel/thanh-toan', 'Thanh toán'],
];

export function TutorNav() {
  const pathname = usePathname();
  return (
    <div className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-200">
      {items.map(([href, label]) => (
        <Link key={href} href={href} className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${pathname === href ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</Link>
      ))}
    </div>
  );
}
