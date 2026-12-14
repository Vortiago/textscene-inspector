import { useCallback, useMemo } from 'react';
import { useSnapshotRead, type NodeRead } from '../../../resources/reading';
import { Camera3DKeepAspect } from '../../../godot/scene/camera3d';
import { readVariant } from '../../../godot/variant/strToVar';
import { VARIANT_TYPE } from '../../../godot/variant/variantType';
import { literalPathOf } from '../../../resources/SubResourceResolver';
import { usePhysicalLightUnits } from '../../../r3f/contexts/ProjectSettingsContext';
import { cameraAttributesKind } from '../../../resources/cameraattributes/kind';
import type { CameraFrustum } from '../../../resources/cameraattributes/types';
import { cameraAttributesResolution } from '../../../r3f/environment/useResolvedCameraAttributes';
import type { CameraLens } from '../../../r3f/viewportRender/projectionFit';
import type { Camera3DProperties, CameraLensAssignment } from './types';

export type SceneCameraLens = CameraLens & CameraFrustum;

function attributesReference(raw: string | undefined): string | undefined {
  if (!raw?.startsWith('Resource')) return raw;
  const parsed = readVariant(raw);
  if ('error' in parsed || parsed.value.type !== VARIANT_TYPE.OBJECT) return raw;
  const path = parsed.value.resource?.path;
  return path ? literalPathOf(path) : raw;
}

function readLens(assignment: CameraLensAssignment, read: NodeRead, physical: boolean) {
  const current = read(attributesReference(assignment.attributes), cameraAttributesKind(physical));
  let frustum = current.value?.frustum;
  let seen: Set<string | undefined> | undefined;
  let fovWritten = false;
  let nearWritten = false;
  let farWritten = false;
  let aspectWritten = false;
  while (assignment.attributes) {
    fovWritten ||= assignment.writtenAfterAttributes?.fov === true;
    nearWritten ||= assignment.writtenAfterAttributes?.near === true;
    farWritten ||= assignment.writtenAfterAttributes?.far === true;
    aspectWritten ||= assignment.writtenAfterAttributes?.keep_aspect === true;
    if (frustum || !assignment.previousLens || (fovWritten && nearWritten && farWritten && aspectWritten))
      break;
    seen ??= new Set([assignment.attributes]);
    assignment = assignment.previousLens;
    frustum = seen.has(assignment.attributes)
      ? null
      : read(attributesReference(assignment.attributes), cameraAttributesKind(physical)).value?.frustum;
    seen.add(assignment.attributes);
  }
  return {
    attributesRead: current,
    physicalAspect: !!frustum && !aspectWritten,
    fov: fovWritten ? undefined : frustum?.fov,
    near: nearWritten ? undefined : frustum?.near,
    far: farWritten ? undefined : frustum?.far,
  };
}

export function useCameraLens(properties: Camera3DProperties) {
  const {
    attributes,
    writtenAfterAttributes,
    previousLens,
    size,
    projection,
    keep_aspect: keepAspect,
  } = properties;
  const physical = usePhysicalLightUnits();
  const resolved = useSnapshotRead(
    useCallback(
      (read) => readLens({ attributes, writtenAfterAttributes, previousLens }, read, physical),
      [attributes, writtenAfterAttributes, previousLens, physical]
    )
  );
  const fov = resolved.fov ?? properties.fov;
  const near = resolved.near ?? properties.near;
  const far = resolved.far ?? properties.far;
  const x = properties.frustum_offset?.x ?? 0;
  const y = properties.frustum_offset?.y ?? 0;
  const lens = useMemo<SceneCameraLens>(
    () => ({ fov, near, far, size, projection, keepAspect, frustumOffset: { x, y } }),
    [fov, near, far, size, projection, keepAspect, x, y]
  );
  const { attributesRead } = resolved;
  const gizmoLens = useMemo(
    () =>
      resolved.physicalAspect && lens.keepAspect === Camera3DKeepAspect.KEEP_WIDTH
        ? { ...lens, keepAspect: Camera3DKeepAspect.KEEP_HEIGHT }
        : lens,
    [lens, resolved.physicalAspect]
  );
  return {
    lens,
    gizmoLens,
    attributes: useMemo(() => cameraAttributesResolution(attributesRead), [attributesRead]),
  };
}
