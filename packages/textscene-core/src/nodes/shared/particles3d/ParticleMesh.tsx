import { useEffect, useMemo } from 'react';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { readyMaterial, useMaterial } from '../../../r3f/materials/useMaterial';
import { useMeshContent } from '../../../r3f/meshes/meshContent';
import { SurfacedMeshDrawer, type MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';
import { useInstanceDraw } from '../../../r3f/visibilityRange/geometryInstance';
import { useResourceResolution } from '../../../resources/useSubOrExtResource';
import { particleInstances, trailInstances } from './particleInstances';
import { surfaceParts } from './surfaceParts';
import { vertexStageBones } from '../../../shaders/spatial/meshAttributes';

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

/** A surface with no bone attributes cannot bend, so it draws whole at each section. */
function TrailPart({ part, buffer, sections }: { part: MeshPart; buffer: Float32Array; sections: number }) {
  const { override } = useInstanceDraw();
  const material = readyMaterial(useMaterial(override ?? part.materials[0]));
  const isBent = material?.data.usesParticleTrails === true && vertexStageBones(part.geometry) !== undefined;
  const instances = useMemo(
    () => (isBent ? trailInstances : particleInstances)(buffer, sections),
    [isBent, buffer, sections]
  );
  return <SurfacedMeshDrawer parts={[part]} instances={instances} />;
}

function SectionInstances({ part, buffer }: { part: MeshPart; buffer: Float32Array }) {
  const instances = useMemo(() => particleInstances(buffer), [buffer]);
  return <SurfacedMeshDrawer parts={[part]} instances={instances} />;
}
