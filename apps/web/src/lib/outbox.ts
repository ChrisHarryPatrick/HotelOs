'use client';
import { useSyncExternalStore } from 'react';
import { api, errorMessage } from './api';
import { isOnline } from './connection';
import { useAuthStore } from '@/store/auth';

// Staff actions go through here. Each is written to the phone first and removed only once the server has it, so a lost
// connection (or a closed page) never loses work. Every action carries its own id, so sending it twice does nothing.
export type FormPart = { name: string; value: string | Blob; filename?: string };
export interface OutboxItem {
  id: string;
  userId: string;
  createdAt: number;
  label: string;
  method: 'patch' | 'post';
  url: string;
  json?: Record<string, unknown>;
  form?: FormPart[];
  effect: { target: 'task' | 'job' | 'report' | 'message'; id: string; kind: 'start' | 'complete' | 'stop' | 'skip' | 'resolve' | 'escalate' | 'report' | 'send'; notes?: string };
  // Set when the server refused it. It stays on screen until the person dismisses it.
  error?: string;
}

let items: OutboxItem[] = [];
const listeners = new Set<() => void>();
const results = new Map<string, unknown>();
let onSent: ((item: OutboxItem) => Promise<unknown>) | undefined;
export const setOnSent = (fn: typeof onSent) => { onSent = fn; };

const changed = () => { items = [...items].sort((a, b) => a.createdAt - b.createdAt); listeners.forEach(l => l()); };

let database: Promise<IDBDatabase | null> | undefined;
function db() {
  database ??= new Promise(resolve => {
    try {
      const req = indexedDB.open('hotelos-outbox', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); } // private browsing: the queue then lives only as long as the page
  });
  return database;
}
async function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const d = await db();
  if (!d) return undefined;
  return new Promise(resolve => {
    const tx = d.transaction('items', mode);
    const req = run(tx.objectStore('items'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => resolve(undefined);
  });
}

let loading: Promise<void> | undefined;
export function loadOutbox() {
  loading ??= store<OutboxItem[]>('readonly', s => s.getAll()).then(saved => {
    const have = new Set(items.map(i => i.id));
    items.push(...(saved ?? []).filter(i => !have.has(i.id)));
    changed();
  });
  return loading;
}
async function save(item: OutboxItem) {
  items = [...items.filter(i => i.id !== item.id), item];
  changed();
  await store('readwrite', s => s.put(item));
}
export async function dismiss(id: string) {
  items = items.filter(i => i.id !== id);
  changed();
  await store('readwrite', s => s.delete(id));
}

function send(item: OutboxItem) {
  const headers: Record<string, string> = { 'X-Client-Action': item.id, 'X-Action-Age-Ms': String(Math.max(0, Date.now() - item.createdAt)) };
  let data: unknown = item.json;
  if (item.form) {
    const fd = new FormData();
    item.form.forEach(p => (typeof p.value === 'string' ? fd.append(p.name, p.value) : fd.append(p.name, p.value, p.filename ?? 'photo.jpg')));
    data = fd;
    headers['Content-Type'] = 'multipart/form-data';
  }
  return api.request({ method: item.method, url: item.url, data, headers, timeout: item.form ? 120_000 : 15_000 });
}

const tryLater = (status?: number) => !status || status >= 500 || [401, 408, 425, 429].includes(status);

async function run() {
  await loadOutbox();
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return;
  for (;;) {
    if (useAuthStore.getState().user?.id !== userId) return; // never send one person's work under another's sign-in
    const item = items.find(i => i.userId === userId && !i.error);
    if (!item) return;
    try {
      const res = await send(item);
      results.set(item.id, res.data);
      await onSent?.(item);
      await dismiss(item.id);
    } catch (e: any) {
      if (tryLater(e?.response?.status)) return;
      await save({ ...item, error: errorMessage(e) });
    }
  }
}

let chain: Promise<void> = Promise.resolve();
export function flush() {
  chain = chain.then(run, run);
  return chain;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

export async function submit(input: Omit<OutboxItem, 'id' | 'userId' | 'createdAt' | 'error'>): Promise<{ sent: boolean; data?: any }> {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) throw new Error('Please sign in again.');
  await loadOutbox();
  const item: OutboxItem = { ...input, id: newId(), userId, createdAt: Date.now() };
  await save(item);
  if (!isOnline()) { void flush(); return { sent: false }; }
  await flush();
  const left = items.find(i => i.id === item.id);
  if (!left) return { sent: true, data: results.get(item.id) };
  if (left.error) {
    await dismiss(item.id);
    throw Object.assign(new Error(left.error), { response: { status: 400, data: { message: left.error } } });
  }
  return { sent: false };
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => items;
const none: OutboxItem[] = [];
// Everything still waiting (or refused) for the signed-in person.
export function useOutbox(): OutboxItem[] {
  const all = useSyncExternalStore(subscribe, snapshot, () => none);
  const userId = useAuthStore(s => s.user?.id);
  return all.filter(i => i.userId === userId);
}
