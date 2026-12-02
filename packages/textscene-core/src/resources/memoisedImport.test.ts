import { describe, expect, it } from 'vitest';
import { memoisedImport } from './memoisedImport';

describe('memoisedImport', () => {
  it('imports once for every call', () => {
    let imports = 0;
    const load = memoisedImport(() => {
      imports++;
      return Promise.resolve('module');
    });
    void load();
    void load();
    expect(imports).toBe(1);
  });

  it('keeps a failed import failed for every later call (edge case)', async () => {
    let imports = 0;
    const load = memoisedImport(() => {
      imports++;
      return Promise.reject(new Error('offline'));
    });
    await expect(load()).rejects.toThrow('offline');
    await expect(load()).rejects.toThrow('offline');
    expect([imports, load.state()]).toEqual([1, 'failed']);
  });
});
