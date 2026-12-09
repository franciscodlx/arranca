import { DomainError } from '../../domain/errors.js';
import type { DomainEvent } from '../../domain/events.js';
import { isAllowedPushEndpoint } from '../../domain/push-endpoint.js';
import { NotFoundError } from '../errors.js';
import type {
  Clock,
  EventPublisher,
  JobRepository,
  PushSender,
  PushSubscriptionData,
  PushSubscriptionRepository,
} from '../ports.js';

export interface CrewDispatchDeps {
  jobs: JobRepository;
  subscriptions: PushSubscriptionRepository;
  /** null: avisos push desactivados (sin llaves VAPID en producción). */
  push: PushSender | null;
  publisher: EventPublisher;
  clock: Clock;
  crews: readonly string[];
  onPushError?: (error: unknown) => void;
}

/**
 * «Activar un equipo» de verdad (ADR 0013): cuando el pago arranca el trabajo, la cuadrilla recibe
 * un aviso push en su celular y confirma que va en camino; el cliente lo ve en vivo.
 */
export class CrewDispatch {
  constructor(private readonly deps: CrewDispatchDeps) {}

  get pushPublicKey(): string | null {
    return this.deps.push?.publicKey ?? null;
  }

  get crews(): readonly string[] {
    return this.deps.crews;
  }

  subscribe(crew: string, subscription: PushSubscriptionData): void {
    this.assertCrew(crew);
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      throw new DomainError('INVALID_PUSH_SUBSCRIPTION', 'Ese servicio de notificaciones no es compatible');
    }
    this.deps.subscriptions.save(crew, subscription, this.deps.clock.now());
  }

  unsubscribe(endpoint: string): void {
    this.deps.subscriptions.remove(endpoint);
  }

  /**
   * Oyente de JobDispatched (después del commit). Nunca lanza: un aviso que no llega no deshace el
   * pago ni el trabajo, y la cuadrilla igual lo ve en su pantalla.
   */
  async notify(event: Extract<DomainEvent, { type: 'JobDispatched' }>): Promise<number> {
    const { push, subscriptions, jobs } = this.deps;
    if (!push) return 0;
    const job = jobs.findById(event.jobId);
    if (!job) return 0;
    const message = {
      title: `Nuevo trabajo: ${job.title}`,
      body: `${job.customerName} ya pagó el anticipo. Toca para confirmar que van en camino.`,
      url: `/cuadrilla?c=${encodeURIComponent(job.crew)}`,
      tag: job.id,
    };
    let sent = 0;
    for (const subscription of subscriptions.listByCrew(job.crew)) {
      try {
        if ((await push.send(subscription, message)) === 'gone') subscriptions.remove(subscription.endpoint);
        else sent += 1;
      } catch (error) {
        this.deps.onPushError?.(error);
      }
    }
    return sent;
  }

  /** La cuadrilla confirma. Idempotente: la segunda vez no vuelve a avisar al cliente. */
  acknowledge(jobId: string): { acknowledged: boolean } {
    const { jobs, clock, publisher } = this.deps;
    const job = jobs.findById(jobId);
    if (!job) throw new NotFoundError('Trabajo');
    const at = clock.now();
    if (!jobs.acknowledge(jobId, at)) return { acknowledged: false };
    publisher.publish([
      { type: 'CrewAcknowledged', quoteId: job.quoteId, jobId: job.id, crew: job.crew, occurredAt: at },
    ]);
    return { acknowledged: true };
  }

  private assertCrew(crew: string): void {
    if (!this.deps.crews.includes(crew)) throw new DomainError('UNKNOWN_CREW', 'Esa cuadrilla no existe');
  }
}
