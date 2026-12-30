import { useEffect, useMemo } from 'react';
import { extend } from '@react-three/fiber';
import { fogVolumeAabb, fogVolumeSize } from '../../../godot/rendering/environment/fogVolume';
import * as logger from '@textscene/utils/logger';
import { useAnimatedValue } from '../../../r3f/contexts/AnimatedValueContext';
import { NodeAabb } from '../../../r3f/components/NodeAabb';
import { PluginGizmo } from '../../../r3f/gizmo/PluginGizmo';
import { FogVolumeObject } from '../../../r3f/fog/fogVolumeObject';
import { visualLayersUserData } from '../../../r3f/visualLayers';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { FOG_VOLUME_MATERIAL, type FogVolumeMaterial } from '../../../resources/materials/fogmaterial';
import { fogMaterialText } from '../../../resources/materials/fogmaterial/text';
import { useNodeResource, type Read } from '../../../resources/reading';
import type { ShaderText } from '../../../resources/materials/shadermaterial/types';
import { Node3D } from '../../base/node3d/Component';
import { FogVolumeGizmo } from './Gizmo';
import { DEFAULT_FOG_SHADER_TEXT, useFogShader } from './useFogShader';
import type { FogVolumeProperties } from './types';
import type { Vector3 } from '../../../godot/math/vector';

/** An element, not a `<primitive>`: it carries no material, and R3F sets its fields as props. */
const FogVolumeElement = extend(FogVolumeObject);

/** The fog shader a volume runs: its material's, Godot's default, or none for a fog VisualShader. */
function shaderOf(material: Read<FogVolumeMaterial>): ShaderText | null {
  if (material.status === 'pending') return null;
  const value = material.value;
  if (value?.kind === 'visual') return null;
  if (value?.kind === 'material') return fogMaterialText(value.material, value.densityTexture);
  return value?.kind === 'shader' ? value.shader : DEFAULT_FOG_SHADER_TEXT;
}

/** Written only by useVisualShaderNotRunLog. A WeakSet lets a dropped material be collected. */
const loggedVisualShaders = new WeakSet<FogVolumeMaterial>();

/** Logs once per material that the previewer adds no fog for its fog VisualShader. */
function useVisualShaderNotRunLog(material: FogVolumeMaterial | null): void {
  useEffect(() => {
    if (material?.kind !== 'visual' || loggedVisualShaders.has(material)) return;
    loggedVisualShaders.add(material);
    logger.info(
      `[FogVolume] Adds no fog for the fog VisualShader ${material.shader}, which the previewer does not run`
    );
  }, [material]);
}

export function FogVolume({ node, children }: NodeComponentProps) {
  const properties = node.properties as FogVolumeProperties;
  const material = useNodeResource(properties.material, FOG_VOLUME_MATERIAL);
  useVisualShaderNotRunLog(material.value);
  const shader = useMemo(() => shaderOf(material), [material]);
  const [applied, textureSlots] = useFogShader(shader);
  const animatedSize = useAnimatedValue<Vector3>('size', (v) => ({
    x: v[0] ?? 0,
    y: v[1] ?? 0,
    z: v[2] ?? 0,
  }));
  // An animated size clamps as an authored one does.
  const size = useMemo(
    () => (animatedSize ? fogVolumeSize(animatedSize) : properties.size),
    [animatedSize, properties.size]
  );

  const aabb = useMemo(() => fogVolumeAabb(properties.shape, size), [properties.shape, size]);

  return (
    <Node3D node={node}>
      <NodeAabb aabb={aabb} />
      <FogVolumeElement
        size={[size.x, size.y, size.z]}
        shape={properties.shape}
        fog={applied?.fog ?? null}
        fogValues={applied}
        userData={visualLayersUserData(properties.layers)}
      />
      {textureSlots}
      <PluginGizmo drawnFor="every-node">
        <FogVolumeGizmo size={size} shape={properties.shape} />
      </PluginGizmo>
      {children}
    </Node3D>
  );
}
