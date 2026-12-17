import { renderHook } from '@testing-library/react';
import { useAnimationTransport, type AnimationTransport } from './AnimationTransportContext';

/** A view's transport with no provider above it, which a test overrides field by field. */
export function transportWithNoControls(): AnimationTransport {
  return renderHook(useAnimationTransport).result.current;
}
