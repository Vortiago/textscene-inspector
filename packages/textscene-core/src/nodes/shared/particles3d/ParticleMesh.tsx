import { useEffect, useMemo, useState } from 'react';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { useMeshContent } from '../../../r3f/meshes/meshContent';
import { SurfacedMeshDrawer, type MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';
import { useResourceResolution } from '../../../resources/useSubOrExtResource';
import { particleInstances, trailInstances } from './particleInstances';
import { surfaceParts } from './surfaceParts';
import { ParticleTrailsReport } from '../../../r3f/spatialShader/particleTrailsReport';

interface ParticleMeshProps {
  /** The raw `mesh` reference each particle draws, or undefined for none. */
  mesh: string | undefined;
  /** One row for each particle, or `sections` rows for each particle of a trail. */
  buffer: Float32Array;
  /** The rows of each particle, set for a trail. */
  sections?: number;
}

/** The mesh at every particle. A node with no mesh, or one that is not loaded yet, draws none. */
export function ParticleMesh({ mesh, buffer, sections }: ParticleMeshProps) {
  const content = useMeshContent(useResourceResolution(mesh, useSceneResources()));
  if (content.kind !== 'surfaced') return null;
  if (sections !== undefined)
    return <TrailParts parts={content.mesh.parts} buffer={buffer} sections={sections} />;
  return (
    <>
      {content.mesh.parts.map((part, index) => (
        <SectionInstances key={index} part={part} buffer={buffer} />
      ))}
    </>
  );
}

/** Each surface on its own, as a trail material draws once a particle and any other once a section. */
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

/** A trail material draws once for each particle, any other once for each section (`render_forward_clustered.cpp:597-599`). */
function TrailPart({ part, buffer, sections }: { part: MeshPart; buffer: Float32Array; sections: number }) {
  const [usesParticleTrails, setUsesParticleTrails] = useState(false);
  const instances = useMemo(
    () => (usesParticleTrails ? trailInstances : particleInstances)(buffer, sections),
    [usesParticleTrails, buffer, sections]
  );
  return (
    <ParticleTrailsReport.Provider value={setUsesParticleTrails}>
      <SurfacedMeshDrawer parts={[part]} instances={instances} />
    </ParticleTrailsReport.Provider>
  );
}

function SectionInstances({ part, buffer }: { part: MeshPart; buffer: Float32Array }) {
  const instances = useMemo(() => particleInstances(buffer), [buffer]);
  return <SurfacedMeshDrawer parts={[part]} instances={instances} />;
}
