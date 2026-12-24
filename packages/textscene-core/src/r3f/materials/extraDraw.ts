import { NO_RAYCAST } from '../../shaders/pipeline/noRaycast';

/**
 * No picking, as the surface's own draw is the node's body, and the shadows the surface receives.
 * @canonical The object settings of an extra draw
 */
export function extraDrawProps() {
  return { raycast: NO_RAYCAST, receiveShadow: true };
}
