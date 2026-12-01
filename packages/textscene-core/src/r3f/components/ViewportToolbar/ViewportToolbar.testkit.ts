import { openScene, type Scene } from '../../../scene/openScene';

/** A scene of one Node3D with no light or environment of its own, as a toolbar test needs. */
export function plainScene(): Scene {
  return openScene({
    source: '[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n',
    provider: { loadResource: async () => null },
  });
}
