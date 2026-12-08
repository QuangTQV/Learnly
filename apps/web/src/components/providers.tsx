'use client';
import { useRouter } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api, post } from '@/lib/api';
import type { Catalog, Me } from '@/lib/types';

interface AuthCtx {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<Me | null>;
  setMe: (m: Me | null) => void;
  logout: () => Promise<void>;
}
const Auth = createContext<AuthCtx>(null as unknown as AuthCtx);
export const useAuth = () => useContext(Auth);

const CatalogCtx = createContext<Catalog | null>(null);
export const useCatalog = () => useContext(CatalogCtx);

interface LiveCtx {
  unreadMessages: number;
  unreadNotifications: number;
  refreshCounts: () => void;
  onMessage: (fn: (p: { conversationId: string; message: unknown }) => void) => () => void;
}
const Live = createContext<LiveCtx>(null as unknown as LiveCtx);
export const useLive = () => useContext(Live);

export function Providers({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const listeners = useRef(new Set<(p: { conversationId: string; message: unknown }) => void>());
  const router = useRouter();

  const refresh = useCallback(async () => {
    try {
      const m = await api<Me | null>('/auth/me');
      setMe(m);
      return m;
    } catch {
      setMe(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    api<Catalog>('/catalog').then(setCatalog).catch(() => undefined);
  }, [refresh]);

  const refreshCounts = useCallback(() => {
    if (!me) return;
    api<{ total: number }>('/conversations/unread').then((r) => setUnreadMessages(r.total)).catch(() => undefined);
    api<{ unread: number }>('/notifications').then((r) => setUnreadNotifications(r.unread)).catch(() => undefined);
  }, [me]);

  // Realtime qua socket; polling 30s làm phương án dự phòng (worker không đẩy socket được)
  useEffect(() => {
    if (!me) return;
    refreshCounts();
    const timer = setInterval(refreshCounts, 30_000);
    let socket: Socket | null = null;
    try {
      socket = io(process.env.NEXT_PUBLIC_SOCKET_URL || '', { path: '/api/socket.io', withCredentials: true, transports: ['websocket', 'polling'] });
      socket.on('message', (p) => { listeners.current.forEach((fn) => fn(p)); refreshCounts(); });
      socket.on('notification', () => refreshCounts());
    } catch { /* bỏ qua: đã có polling */ }
    return () => { clearInterval(timer); socket?.disconnect(); };
  }, [me, refreshCounts]);

  const onMessage = useCallback((fn: (p: { conversationId: string; message: unknown }) => void) => {
    listeners.current.add(fn);
    return () => { listeners.current.delete(fn); };
  }, []);

  // Đăng ký service worker để nhận thông báo đẩy (nếu người dùng đã bật)
  useEffect(() => {
    if (me && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, [me]);

  const logout = useCallback(async () => {
    // Máy dùng chung: gỡ đăng ký thông báo đẩy của thiết bị này trước khi đăng xuất
    try {
      const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription();
      if (sub) { await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined); await sub.unsubscribe(); }
    } catch { /* bỏ qua */ }
    await post('/auth/logout').catch(() => undefined);
    setMe(null);
    router.push('/');
  }, [router]);

  return (
    <Auth.Provider value={{ me, loading, refresh, setMe, logout }}>
      <CatalogCtx.Provider value={catalog}>
        <Live.Provider value={{ unreadMessages, unreadNotifications, refreshCounts, onMessage }}>{children}</Live.Provider>
      </CatalogCtx.Provider>
    </Auth.Provider>
  );
}
