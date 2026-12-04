import { instanceUniformsUserData } from '../../shaders/uniforms/instanceSlots';
import { visualLayersUserData } from '../visualLayers';
import type { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';

/** The `userData` of each draw of an instance: its layers, and its instance uniforms' slots under a node. */
export const drawnUserData = (layers: number, node: NodeInstanceValues | null) => ({
  ...visualLayersUserData(layers),
  ...instanceUniformsUserData(node),
});
