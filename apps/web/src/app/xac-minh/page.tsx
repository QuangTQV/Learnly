import { Suspense } from 'react';
import { VerifyPhoneForm } from '@/components/pages/auth-forms';
import { Spinner } from '@/components/ui';

export const metadata = { title: 'Xác minh số điện thoại' };

export default function Page() {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-12">
      <div className="card p-6 sm:p-8">
        <h1 className="mb-6 text-2xl font-bold">Xác minh số điện thoại</h1>
        <Suspense fallback={<Spinner />}><VerifyPhoneForm /></Suspense>
      </div>
    </div>
  );
}
