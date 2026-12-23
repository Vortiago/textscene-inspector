import type { FontMetrics } from './fontMetrics';

/** `metrics` under its `own` properties. One wrapper per key, so a layout memoised on it keeps its hits. */
export function wrappedFace<Metrics extends FontMetrics>(
  metrics: Metrics,
  wrappers: Map<string, FontMetrics>,
  key: string,
  own: PropertyDescriptorMap
): Metrics {
  let wrapped = wrappers.get(key);
  if (!wrapped) wrappers.set(key, (wrapped = Object.create(metrics, own) as FontMetrics));
  return wrapped as Metrics;
}
