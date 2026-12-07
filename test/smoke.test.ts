import { describe, expect, it } from 'vitest';
import config from '../vite.config';

describe('smoke', () => {
  it('serves under the Pages sub-path', () => {
    expect(config.base).toBe('/illustrated-mlkem/');
  });
});
