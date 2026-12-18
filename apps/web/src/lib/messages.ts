'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LIVE_QUERY } from '@/lib/live';
import { useAuthStore } from '@/store/auth';
import { areaOf } from '@/lib/roles';
import type { OutboxItem } from '@/lib/outbox';

export interface MessageImage { id: string; mimeType: string; sizeBytes: number }
export interface Message { id: string; fromStaff: boolean; senderName: string; body: string; important: boolean; readAt: string | null; createdAt: string; images: MessageImage[] }
export interface Contact { employeeId: string; name: string; team: 'HOUSEKEEPING' | 'MAINTENANCE'; unread: number; last: Message | null }

export const canMessage = (role?: string | null) => !!role && role !== 'AUDITOR';

export function useContacts() {
  const user = useAuthStore(s => s.user);
  return useQuery<{ people: Contact[]; unread: number }>({
    queryKey: ['messages', user?.propertyId],
    queryFn: () => api.get(`/properties/${user?.propertyId}/messages`).then(r => r.data),
    enabled: !!user?.propertyId && areaOf(user.role) === 'manager' && canMessage(user.role),
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export function useMyMessages() {
  const user = useAuthStore(s => s.user);
  return useQuery<{ messages: Message[]; unread: number }>({
    queryKey: ['my-messages', user?.propertyId],
    queryFn: () => api.get(`/properties/${user?.propertyId}/my/messages`).then(r => r.data),
    enabled: !!user?.propertyId && areaOf(user.role) !== 'manager',
    ...LIVE_QUERY,
  });
}

// A short line for lists and pop-ups: the words, or "Photo" when only pictures were sent.
export const preview = (m: Pick<Message, 'body' | 'images'>) => m.body.trim() || (m.images.length > 1 ? `${m.images.length} photos` : 'Photo');

// What a message still waiting on the phone says, whether it was saved as text or as a form with pictures.
export function pendingMessage(i: OutboxItem) {
  const text = i.form?.find(p => p.name === 'body')?.value;
  return { id: i.id, body: String(i.json?.body ?? (typeof text === 'string' ? text : '')), photos: i.form?.filter(p => p.name === 'photos').length ?? 0 };
}

export function messageForm(fields: Record<string, string | boolean | undefined>, photos: File[]) {
  const fd = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v !== undefined) fd.append(k, String(v)); });
  photos.forEach(f => fd.append('photos', f, f.name));
  return fd;
}
