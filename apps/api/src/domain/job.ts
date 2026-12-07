/** El trabajo que arranca cuando el anticipo queda cubierto. Uno por cotización. */
export interface Job {
  readonly id: string;
  readonly quoteId: string;
  readonly crew: string;
  readonly title: string;
  readonly customerName: string;
  readonly dispatchedAt: Date;
}
