'use client';
import { useSyncExternalStore } from 'react';

// Whether the hotel system can be reached. The phone can be on wifi and still not reach it, so requests decide.
let online = typeof navigator === 'undefined' ? true : navigator.onLine;
const listeners = new Set<() => void>();

export function setOnline(next: boolean) {
  if (next === online) return;
  online = next;
  listeners.forEach(l => l());
}
export const isOnline = () => online;
export const onConnectionChange = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useOnline = () => useSyncExternalStore(onConnectionChange, isOnline, () => true);

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => setOnline(false));
  window.addEventListener('online', () => setOnline(true));
}
