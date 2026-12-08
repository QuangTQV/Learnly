/* Service worker của Learnly: nhận thông báo đẩy và mở đúng trang khi bấm vào.
   Không cache nội dung (dữ liệu lớp học luôn lấy mới từ máy chủ). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Learnly', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Learnly', {
    body: data.body || '',
    icon: '/icons/192',
    badge: '/icons/96',
    tag: data.tag,
    // Tin nhắn mới thay thế thông báo cũ của cùng cuộc trò chuyện nhưng vẫn rung/kêu lại
    renotify: !!data.tag && String(data.tag).startsWith('msg-'),
    data: { url: data.url || '/thong-bao' },
    lang: 'vi',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : '/', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin && 'focus' in c) { await c.focus(); return c.navigate(url); }
    }
    return self.clients.openWindow(url);
  })());
});
