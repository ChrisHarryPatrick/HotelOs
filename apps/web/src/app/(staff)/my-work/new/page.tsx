'use client';
import { Suspense } from 'react';
import { ProblemForm } from '@/components/staff/ProblemForm';
import { useAuthStore } from '@/store/auth';

export default function NewWorkOrderPage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  return (
    <Suspense fallback={null}>
      <ProblemForm base={`/properties/${propertyId}/my/maintenance`} postPath="/jobs" backHref="/my-work" heading="New work order"
        submitText="Create work order" successText="Work order created" invalidate={['tech-jobs']} offerAssignChoice />
    </Suspense>
  );
}
