'use client';
import { Bell, BellOff, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, post } from '@/lib/api';
import { Alert, Button } from './ui';

/**
 * Thông báo đẩy qua Web Push: nhắc lịch học, hóa đơn, bài tập tới điện thoại kể cả khi không mở Learnly.
 * Android/máy tính: bật trực tiếp trên trình duyệt. iPhone (iOS 16.4+): cần "Thêm vào Màn hình chính" rồi mở từ biểu tượng.
 */

type State = 'loading' | 'unsupported' | 'ios-install' | 'disabled' | 'denied' | 'off' | 'on';

function b64ToUint8(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

export async function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => null);
}

export function usePush() {
  const [state, setState] = useState<State>('loading');
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      setState(isIos() && !isStandalone() ? 'ios-install' : 'unsupported');
      return;
    }
    const cfg = await api<{ enabled: boolean }>('/push/config').catch(() => ({ enabled: false }));
    if (!cfg.enabled) return setState('disabled');
    if (Notification.permission === 'denied') return setState('denied');
    const reg = await registerServiceWorker();
    const sub = await reg?.pushManager.getSubscription();
    setState(sub ? 'on' : 'off');
  }, []);

  useEffect(() => { check(); }, [check]);

  const enable = async () => {
    setError(null);
    try {
      const cfg = await api<{ enabled: boolean; publicKey: string | null }>('/push/config');
      if (!cfg.enabled || !cfg.publicKey) return setState('disabled');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return setState(permission === 'denied' ? 'denied' : 'off');
      const reg = await registerServiceWorker();
      if (!reg) throw new Error('Trình duyệt không hỗ trợ');
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(cfg.publicKey) });
      const json = sub.toJSON();
      await post('/push/subscribe', { endpoint: json.endpoint, keys: json.keys });
      setState('on');
    } catch (e) { setError((e as Error).message || 'Không bật được thông báo'); }
  };

  const disable = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined); await sub.unsubscribe(); }
    setState('off');
  };

  return { state, error, enable, disable };
}

export function PushSettings() {
  const { state, error, enable, disable } = usePush();
  if (state === 'loading' || state === 'disabled') return null;
  return (
    <div className="card space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Bell className="h-4 w-4" /> Thông báo trên điện thoại</h2>
      <p className="text-sm text-slate-600">Nhận nhắc lịch học, nhận xét buổi học, hóa đơn học phí ngay trên điện thoại.</p>
      <Alert>{error}</Alert>
      {state === 'on' && <><p className="text-sm text-emerald-700">✓ Đã bật trên thiết bị này.</p><Button variant="ghost" size="sm" onClick={disable}><BellOff className="h-4 w-4" /> Tắt trên thiết bị này</Button></>}
      {state === 'off' && <Button onClick={enable}><Bell className="h-4 w-4" /> Bật thông báo</Button>}
      {state === 'denied' && <Alert kind="warning">Bạn đã chặn thông báo của Learnly. Hãy mở cài đặt trang web trên trình duyệt và cho phép thông báo.</Alert>}
      {state === 'ios-install' && <Alert kind="info">Trên iPhone: bấm nút <b>Chia sẻ</b> → <b>Thêm vào MH chính</b>, sau đó mở Learnly từ biểu tượng trên màn hình chính và bật thông báo tại đây.</Alert>}
      {state === 'unsupported' && <p className="text-sm text-slate-500">Trình duyệt này chưa hỗ trợ thông báo đẩy. Hãy dùng Chrome, Edge, Safari bản mới.</p>}
    </div>
  );
}

/** Lời nhắc bật thông báo, hiện một lần ở trang lớp học (có thể ẩn). */
export function PushPrompt() {
  const { state, enable } = usePush();
  const [hidden, setHidden] = useState(true);
  useEffect(() => { setHidden(localStorage.getItem('learnly.pushPrompt') === 'hidden'); }, []);
  if (hidden || !(state === 'off' || state === 'ios-install')) return null;
  const hide = () => { localStorage.setItem('learnly.pushPrompt', 'hidden'); setHidden(true); };
  return (
    <div className="card mb-5 flex items-start gap-3 border-brand-200 bg-brand-50 p-4 text-sm">
      <Bell className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" />
      <div className="flex-1">
        <p className="font-medium text-brand-900">Nhận nhắc lịch học và thông báo trên điện thoại</p>
        {state === 'off' ? <Button size="sm" className="mt-2" onClick={async () => { await enable(); hide(); }}>Bật thông báo</Button>
          : <p className="mt-1 text-brand-800">Trên iPhone: bấm <b>Chia sẻ</b> → <b>Thêm vào MH chính</b>, rồi mở Learnly từ màn hình chính để bật thông báo.</p>}
      </div>
      <button onClick={hide} aria-label="Ẩn" className="text-brand-700"><X className="h-4 w-4" /></button>
    </div>
  );
}
