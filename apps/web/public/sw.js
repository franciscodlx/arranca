/*
 * Service worker de Arranca (iteración 7, ADR 0013). Solo hace dos cosas: mostrar el aviso push de
 * un trabajo nuevo y abrir la vista de la cuadrilla al tocarlo. No guarda nada en caché.
 */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Arranca', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Nuevo trabajo en Arranca';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      lang: 'es-MX',
      // Un aviso por trabajo: si llega dos veces, reemplaza al anterior en lugar de duplicarlo.
      tag: data.tag || 'arranca',
      renotify: true,
      requireInteraction: true,
      data: { url: data.url || '/cuadrilla' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/cuadrilla', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).pathname === '/cuadrilla');
      if (open) return open.navigate(target).then((w) => (w ?? open).focus());
      return self.clients.openWindow(target);
    }),
  );
});
