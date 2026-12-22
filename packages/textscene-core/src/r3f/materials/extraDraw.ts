import { NO_RAYCAST } from '../../shaders/pipeline/noRaycast';
import { nextPassRenderOrder } from './passOrder';

/**
 * What every extra draw sets on its object, a React element and a cloned object alike: its place
 * in the instance's draw order, no picking, since the surface's own draw is the node's pickable
 * body, and shadows received as the surface receives them.
 *
 * @canonical The object settings of an extra draw
 */
export function extraDrawProps(ordinal: number) {
  return { renderOrder: nextPassRenderOrder(ordinal), raycast: NO_RAYCAST, receiveShadow: true };
}
