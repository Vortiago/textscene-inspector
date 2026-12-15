export type JobWidth = 'auto' | 1 | 2 | 4;

export function jobPolicy(requested: JobWidth, hint: number | undefined) {
  if (requested !== 'auto' && requested !== 1 && requested !== 2 && requested !== 4)
    throw new RangeError('Expected auto, 1, 2 or 4 job workers');
  const hardwareConcurrency = hint && Number.isSafeInteger(hint) && hint > 0 ? hint : null;
  // Leave two logical processors for the editor and rendering, even under a host override.
  const limit = Math.max(1, (hardwareConcurrency ?? 1) - 2);
  return {
    requested,
    hardwareConcurrency,
    width: Math.min(requested === 'auto' ? 4 : requested, limit),
    byteLimit: 128 * 1024 * 1024,
    growthTexels: requested === 'auto' ? 65536 : 0,
  };
}

export type JobPolicy = ReturnType<typeof jobPolicy>;

let policy = jobPolicy('auto', globalThis.navigator?.hardwareConcurrency);
let started = false;

export function configureJobWorkers(width: JobWidth): void {
  if (started) {
    if (width !== policy.requested) throw new Error('Configure job workers before mounting the first view');
    return;
  }
  policy = jobPolicy(width, globalThis.navigator?.hardwareConcurrency);
}

export function pageJobPolicy(lock = false): Readonly<JobPolicy> {
  if (lock) started = true;
  return policy;
}
