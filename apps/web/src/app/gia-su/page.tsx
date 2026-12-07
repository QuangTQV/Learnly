import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TutorSearch } from '@/components/pages/tutor-search';
import { Spinner } from '@/components/ui';

export const metadata: Metadata = { title: 'Tìm gia sư', description: 'Tìm gia sư đã xác minh theo môn, lớp, khu vực, học phí và đánh giá.' };

export default function Page() {
  return <Suspense fallback={<Spinner />}><TutorSearch /></Suspense>;
}
