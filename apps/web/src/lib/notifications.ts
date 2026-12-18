'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';

export interface NotificationItem {
  key: string; kind: 'leave' | 'maint-open' | 'maint-approval'; section: 'time-off' | 'maintenance';
  title: string; detail: string; at: string; ageMinutes: number; priority: string | null; link: string;
  seen: boolean; overdue: boolean; overdueReason: string | null;
}
export interface SectionCount { total: number; unseen: number; overdue: number }
export interface NotificationData { serverTime: string; counts: { timeOff: SectionCount; maintenance: SectionCount }; items: NotificationItem[] }

export function useNotifications() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  return useQuery<NotificationData>({
    queryKey: ['notifications', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/notifications`).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}
