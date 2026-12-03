import { useCallback, useMemo } from 'react';
import { useSnapshotRead, type NodeRead } from '../../../resources/reading';
import { CAMERA_ATTRIBUTES } from '../../../resources/cameraattributes/kind';
import type { CameraFrustum } from '../../../resources/cameraattributes/types';
import { cameraAttributesResolution } from '../../../r3f/environment/useResolvedCameraAttributes';
import type { CameraLens } from '../../../r3f/viewportRender/projectionFit';
import type { Camera3DProperties, CameraLensAssignment } from './types';

export type SceneCameraLens = CameraLens & CameraFrustum;

function readLens(assignment: CameraLensAssignment, read: NodeRead) {
  const current = read(assignment.attributes, CAMERA_ATTRIBUTES);
  let frustum = current.value?.frustum;
  let seen: Set<string | undefined> | undefined;
  let fovWritten = false;
  let nearWritten = false;
  let farWritten = false;
  while (assignment.attributes) {
    fovWritten ||= assignment.writtenAfterAttributes?.fov === true;
    nearWritten ||= assignment.writtenAfterAttributes?.near === true;
    farWritten ||= assignment.writtenAfterAttributes?.far === true;
    if (frustum || !assignment.previousLens || (fovWritten && nearWritten && farWritten)) break;
    seen ??= new Set([assignment.attributes]);
    assignment = assignment.previousLens;
    frustum = seen.has(assignment.attributes)
      ? null
      : read(assignment.attributes, CAMERA_ATTRIBUTES).value?.frustum;
    seen.add(assignment.attributes);
  }
  return {
    attributesRead: current,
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
  const resolved = useSnapshotRead(
    useCallback(
      (read) => readLens({ attributes, writtenAfterAttributes, previousLens }, read),
      [attributes, writtenAfterAttributes, previousLens]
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
  return { lens, attributes: useMemo(() => cameraAttributesResolution(attributesRead), [attributesRead]) };
}
