/** light_storage.cpp:697-703 */
export function softShadowScale(shadowBlur: number, angularDistance: number, qualityRadius: number): number {
  return angularDistance > 0 ? shadowBlur : shadowBlur * qualityRadius;
}
