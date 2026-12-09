import { describe, expect, it } from 'vitest';
import { urlBase64ToBytes } from './push';

describe('urlBase64ToBytes', () => {
  it('decodifica base64url sin relleno', () => {
    expect(Array.from(urlBase64ToBytes('AQID_-8'))).toEqual([1, 2, 3, 255, 239]);
  });
});
