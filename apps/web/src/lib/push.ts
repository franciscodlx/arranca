/**
 * Avisos push para la cuadrilla (Push API + Notifications + service worker). Mejora progresiva:
 * sin soporte, la vista de cuadrilla funciona igual en vivo mientras esté abierta.
 */
export type PushSupport = 'supported' | 'unsupported' | 'needs-install';

export function pushSupport(): PushSupport {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) return 'unsupported';
  if ('PushManager' in window) return 'supported';
  // iOS solo expone Push a las apps agregadas a la pantalla de inicio.
  return /iPhone|iPad/.test(navigator.userAgent) ? 'needs-install' : 'unsupported';
}

/** Llave VAPID en base64url → bytes, como la pide PushManager.subscribe. */
export function urlBase64ToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export interface SubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Pide permiso (solo tras un gesto de la persona) y suscribe este navegador. */
export async function enablePush(publicKey: string): Promise<SubscriptionJson | 'denied'> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToBytes(publicKey),
    }));
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.['p256dh'] || !json.keys['auth']) {
    throw new Error('El navegador no entregó una suscripción completa');
  }
  return { endpoint: json.endpoint, keys: { p256dh: json.keys['p256dh'], auth: json.keys['auth'] } };
}

/** Suscripción vigente de este navegador, si ya activó los avisos antes. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}
