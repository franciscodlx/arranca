import { describe, expect, it } from 'vitest';
import { matchRoute } from './router';

describe('matchRoute', () => {
  it('resuelve las pantallas', () => {
    expect(matchRoute('/')).toEqual({ name: 'business' });
    expect(matchRoute('/tablero')).toEqual({ name: 'board' });
    expect(matchRoute('/presentador')).toEqual({ name: 'presenter' });
    expect(matchRoute('/cuenta')).toEqual({ name: 'account' });
    expect(matchRoute('/cuadrilla')).toEqual({ name: 'crew' });
    expect(matchRoute('/pedir')).toEqual({ name: 'order' });
    expect(matchRoute('/c/f1f869f3-48b4-446f-a32f-83332231da3e')).toEqual({
      name: 'customer',
      id: 'f1f869f3-48b4-446f-a32f-83332231da3e',
    });
  });

  it('rechaza rutas desconocidas o ids sospechosos', () => {
    expect(matchRoute('/c/../../etc')).toEqual({ name: 'notFound' });
    expect(matchRoute('/otra')).toEqual({ name: 'notFound' });
  });
});
