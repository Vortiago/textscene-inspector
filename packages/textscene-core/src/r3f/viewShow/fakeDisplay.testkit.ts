import { vi } from 'vitest';

/** A window whose ratio a test changes, telling each `resolution` query of the old ratio. */
export function fakeDisplay(ratio: number) {
  const queries: { media: string; listener?: () => void }[] = [];
  vi.stubGlobal('devicePixelRatio', ratio);
  vi.stubGlobal('matchMedia', (media: string) => {
    const query: { media: string; listener?: () => void } = { media };
    queries.push(query);
    return {
      addEventListener: (_: 'change', listener: () => void) => (query.listener = listener),
      removeEventListener: () => (query.listener = undefined),
    };
  });
  return {
    moveTo(next: number) {
      const told = queries.filter(({ media }) => media.includes(`${ratio}dppx`));
      ratio = next;
      vi.stubGlobal('devicePixelRatio', next);
      told.forEach(({ listener }) => listener?.());
    },
  };
}
