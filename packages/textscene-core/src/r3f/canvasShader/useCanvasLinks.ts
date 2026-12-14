import { useEffect, useMemo, useState } from 'react';
import { useViewWork } from '../../resources/ResourceLoaderContext';

interface LinkResult {
  readonly id: symbol;
  readonly error?: unknown;
}

/** Give uploads and input a turn between the first links, and emit the draw in a separate task. */
export function useCanvasLinks(steps: readonly (() => void)[] | null): boolean {
  const work = useViewWork()?.textures;
  const job = useMemo(() => (steps?.length ? { steps, id: Symbol() } : null), [steps]);
  const [result, setResult] = useState<LinkResult | null>(null);
  const ready = !job || result?.id === job.id;
  useEffect(() => {
    if (!job || ready) return;
    const end = work?.begin();
    let index = 0;
    const advance = () => {
      const step = job.steps[index++];
      if (!step) {
        setResult({ id: job.id });
        return;
      }
      try {
        step();
        timer = setTimeout(advance, 0);
      } catch (error) {
        setResult({ id: job.id, error });
      }
    };
    let timer = setTimeout(advance, 0);
    return () => {
      clearTimeout(timer);
      end?.();
    };
  }, [job, ready, work]);
  if (job && result?.id === job.id && 'error' in result) throw result.error;
  return ready;
}
