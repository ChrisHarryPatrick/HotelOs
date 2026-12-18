'use client';
import { Suspense } from 'react';
import { ProblemForm } from '@/components/staff/ProblemForm';
import { useAuthStore } from '@/store/auth';

export default function NewIssuePage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  return (
    <Suspense fallback={null}>
      <ProblemForm base={`/properties/${propertyId}/my/housekeeping`} postPath="/issues" backHref="/my-issues" heading="Report a problem"
        submitText="Send to maintenance" successText="Sent to maintenance" invalidate={['hk-issues']} />
    </Suspense>
  );
}
