import { memo, useEffect, useMemo } from 'react';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { useMeshContent } from '../../../r3f/meshes/meshContent';
import { SurfacedMeshDrawer, type MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';
import { useResourceResolution } from '../../../resources/useSubOrExtResource';
import { particleInstances, trailInstances } from './particleInstances';
import { surfaceParts } from './surfaceParts';
import type { LiveRows } from './liveRows';
import { MAX_MESH_SURFACES } from '../../../godot/rendering/rendering.js';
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
  /** The draw passes of the emitter before this mesh, none for an emitter of one mesh. */
  pass?: number;
}

/** The mesh at every particle, none until it loads. A memo: the same live buffer renders no draw. */
export const ParticleMesh = memo(function ParticleMesh({
  mesh,
  buffer,
  sections,
  rows,
  pass = 0,
}: ParticleMeshProps) {
  const content = useMeshContent(useResourceResolution(mesh, useSceneResources()));
  const surfaced = content.kind === 'surfaced' ? content.mesh : null;
  const parts = useMemo(() => surfaced?.parts.map((part) => partOfPass(part, pass)), [surfaced, pass]);
  if (!parts) return null;
  if (sections !== undefined) return <TrailParts parts={parts} buffer={buffer} sections={sections} />;
  return (
    <>
      {parts.map((part, index) => (
        <PlainInstances key={index} part={part} buffer={buffer} rows={rows} />
      ))}
    </>
  );
});

// render_forward_clustered.cpp:4302-4322
/** `part` with its surfaces after every surface of an earlier draw pass. */
function partOfPass(part: MeshPart, pass: number): MeshPart {
  const groupCount = Math.max(part.materials.length, 1);
  const surfaceIndices = Array.from(
    { length: groupCount },
    (_, group) => pass * MAX_MESH_SURFACES + (part.surfaceIndices?.[group] ?? group)
  );
  return { ...part, surfaceIndices };
}

/** Each surface on its own, as each picks its instance count from its own material. */
function TrailParts({
  parts,
  buffer,
  sections,
}: {
  parts: readonly MeshPart[];
  buffer: LiveRows;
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

function TrailPart({ part, buffer, sections }: { part: MeshPart; buffer: LiveRows; sections: number }) {
  const instances = useMemo(() => trailInstances(buffer, sections), [buffer, sections]);
  return <SurfacedMeshDrawer parts={[part]} instances={instances} />;
}

function PlainInstances({ part, buffer, rows }: { part: MeshPart; buffer: LiveRows; rows: MultiMeshFormat }) {
  const instances = useMemo(() => particleInstances(buffer, rows), [buffer, rows]);
  return <SurfacedMeshDrawer parts={[part]} instances={instances} />;
}
