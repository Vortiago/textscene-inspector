import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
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

  it('logs a failed import once, for every caller that waits on it (error)', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const load = memoisedImport(() => Promise.reject(new Error('offline')));
    await Promise.allSettled([load(), load()]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
