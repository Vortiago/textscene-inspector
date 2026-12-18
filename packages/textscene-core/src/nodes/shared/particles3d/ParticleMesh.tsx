import { memo, useEffect, useMemo } from 'react';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { useMeshContent } from '../../../r3f/meshes/meshContent';
import { SurfacedMeshDrawer, type MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';
import { useResourceResolution } from '../../../resources/useSubOrExtResource';
import { particleInstances, trailInstances } from './particleInstances';
import { surfaceParts } from './surfaceParts';
import type { LiveRows } from './liveRows';
import type { MultiMeshFormat } from '../../../godot/scene/multiMesh.js';

interface ParticleMeshProps {
  /** The raw `mesh` reference each particle draws, or undefined for none. */
  mesh: string | undefined;
  /** One row for each particle, or `sections` rows for each particle of a trail. */
  buffer: LiveRows;
  /** The rows of each particle, set for a trail. */
  sections?: number;
  /** The rows of a buffer with no trail: a GPU emitter's particle rows, or a CPU emitter's MultiMesh. */
  rows: MultiMeshFormat;
}

/** The mesh at every particle, none until it loads. A memo: the same live buffer renders no draw. */
export const ParticleMesh = memo(function ParticleMesh({ mesh, buffer, sections, rows }: ParticleMeshProps) {
  const content = useMeshContent(useResourceResolution(mesh, useSceneResources()));
  if (content.kind !== 'surfaced') return null;
  if (sections !== undefined)
    return <TrailParts parts={content.mesh.parts} buffer={buffer.rows} sections={sections} />;
  return (
    <>
      {content.mesh.parts.map((part, index) => (
        <PlainInstances key={index} part={part} buffer={buffer} rows={rows} />
      ))}
    </>
  );
});

/** Each surface on its own, as each picks its instance count from its own material. */
function TrailParts({
  parts,
  buffer,
  sections,
}: {
  parts: readonly MeshPart[];
  buffer: Float32Array;
  sections: number;
}) {
  const surfaces = useMemo(() => parts.flatMap(surfaceParts), [parts]);
  useEffect(() => () => disposeSplitGeometries(surfaces, parts), [surfaces, parts]);
  return (
    <>
      {surfaces.map((part, index) => (
        <TrailPart key={index} part={part} buffer={buffer} sections={sections} />
      ))}
    </>
  );
}

function disposeSplitGeometries(surfaces: readonly MeshPart[], parts: readonly MeshPart[]): void {
  const whole = new Set(parts.map((part) => part.geometry));
  for (const { geometry } of surfaces) if (!whole.has(geometry)) geometry.dispose();
}

function TrailPart({ part, buffer, sections }: { part: MeshPart; buffer: Float32Array; sections: number }) {
  const instances = useMemo(() => trailInstances(buffer, sections), [buffer, sections]);
  return <SurfacedMeshDrawer parts={[part]} instances={instances} />;
}

function PlainInstances({ part, buffer, rows }: { part: MeshPart; buffer: LiveRows; rows: MultiMeshFormat }) {
  const instances = useMemo(() => particleInstances(buffer, rows), [buffer, rows]);
  return <SurfacedMeshDrawer parts={[part]} instances={instances} />;
}
