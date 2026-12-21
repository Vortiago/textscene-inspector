import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_PORTS, previewPort } from './ports.mjs';

const HARNESSES = Object.keys(PREVIEW_PORTS);

describe('previewPort', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('gives each harness its own default port, so any two can run side by side', () => {
    for (const harness of HARNESSES) vi.stubEnv(PREVIEW_PORTS[harness].envName, '');
    const ports = HARNESSES.map((harness) => previewPort(harness).port);
    expect(new Set(ports).size).toBe(HARNESSES.length);
  });

  it('gives each harness its own override variable, so moving one moves no other', () => {
    const names = HARNESSES.map((harness) => previewPort(harness).portEnvName);
    expect(new Set(names).size).toBe(HARNESSES.length);
  });

  it("answers the harness's default port and the variable that moves it", () => {
    vi.stubEnv('VISUAL_PORT', '');
    expect(previewPort('visual')).toEqual({ port: 4317, portEnvName: 'VISUAL_PORT', strictPort: false });
  });

  it.each(HARNESSES)('honours the exact override for %s even at its default', (harness) => {
    const { port, envName } = PREVIEW_PORTS[harness];
    for (const requested of [port, 5001]) {
      vi.stubEnv(envName, String(requested));
      expect(previewPort(harness)).toEqual({ port: requested, portEnvName: envName, strictPort: true });
    }
  });

  it.each(['soon', '0', '-1', '3.5', '65536'])('rejects invalid override %s', (value) => {
    vi.stubEnv('PERF_PORT', value);
    expect(() => previewPort('perf')).toThrow(/PERF_PORT/);
  });

  it('names the harness it does not know (error case)', () => {
    expect(() => previewPort('visul')).toThrow(/expected one of .*visual.*, got "visul"/);
  });
});
