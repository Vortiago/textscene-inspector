import { useEffect } from 'react';
import { sameData } from '../../utils/sameData.js';
import type { AnimationTransport, PlayerRegistration } from '../contexts/AnimationTransportContext.js';
import { useByValue } from '../hooks/useByValue.js';

/**
 * Null lists nothing. A registration stops the clip that plays, so only new content registers again.
 *
 * @canonical List a driver's clips in the Animation tab while it is selected
 */
export function usePlayerRegistration(
  registerPlayer: AnimationTransport['registerPlayer'],
  registration: PlayerRegistration | null
): void {
  const listed = useByValue(registration, sameData);
  useEffect(() => (listed ? registerPlayer(listed) : undefined), [registerPlayer, listed]);
}
