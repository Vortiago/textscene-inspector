import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { geometryPrimitive } from '../../resources/meshes/godotSurface';
import { drawnTag } from '../meshes/meshContent';
import { boxlessUserData } from '../bounds';
import { extraDrawProps } from '../materials/extraDraw';
import type { ScopedReference } from '../../resources/reading';
import { NextPassChain, type ChainDrawFactory, type ChainDrawSpec } from '../materials/nextPass';
import { setDrawPlace } from '../../shaders/pipeline/drawPlace';
import { SurfaceMaterialSlot } from '../materials/SurfaceMaterialSlot';
import { SurfaceMaterialSlots, overriddenSources } from '../materials/SurfaceMaterialSlots';
import { useOneSurfaceStartingMaterial } from '../materials/useOneSurfaceStartingMaterial';
import { raycastInstanced, useSharedInstances } from '../meshes/sharedInstances';
import { drawHookProps, type ShadowCastingEffects } from '../shadowCasting';
import {
  useInstanceDrawOr,
  useInstanceUniformsOrNull,
  type OwnInstanceDraw,
} from '../visibilityRange/geometryInstance';
import { drawnUserData } from '../instanceUniforms/drawnUserData';
import type { InstancesBounds, MeshInstances } from './meshInstances';
import type { MeshPart } from './SurfacedMeshDrawer';
import { releaseMultiMeshRows, setMultiMeshRows } from '../materials/multiMeshRows';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';
import { ParticleTrailsReport } from '../spatialShader/particleTrailsReport';

interface InstancedPartsProps {
  parts: readonly MeshPart[];
  instances: MeshInstances;
  owner?: OwnInstanceDraw;
}

export function InstancedParts({ parts, instances, owner }: InstancedPartsProps) {
  return (
    <>
      {parts.map((part, index) => (
        <InstancedPart key={index} part={part} instances={instances} owner={owner} />
      ))}
    </>
  );
}

/** What every draw of one part at the instances shares. */
interface PartAtInstances {
  geometry: THREE.InstancedBufferGeometry;
  /** Null for instances that three culls none of. */
  bounds: InstancesBounds | null;
  userData: object;
  multiMesh: MultiMeshFormat;
}

function InstancedPart({ part, instances, owner }: { part: MeshPart } & Omit<InstancedPartsProps, 'parts'>) {
  const draw = useInstanceDrawOr(owner);
  const { perParticle } = instances;
  return (
    <Placed source={part.geometry} instances={instances} layers={draw.layers}>
      {(placed) =>
        perParticle ? (
          <Placed source={part.geometry} instances={perParticle} layers={draw.layers}>
            {(trail) => <PartDraws part={part} draw={draw} placed={placed} perParticle={trail} />}
          </Placed>
        ) : (
          <PartDraws part={part} draw={draw} placed={placed} perParticle={null} />
        )
      }
    </Placed>
  );
}

/** `source` at `instances`, written before the paint that draws it. */
function Placed({
  source,
  instances,
  layers,
  children,
}: {
  source: THREE.BufferGeometry;
  instances: MeshInstances;
  layers: number;
  children: (placed: PartAtInstances) => ReactNode;
}) {
  const { count, geometryOver, multiMesh, boundsOver } = instances;
  const geometry = useMemo(() => geometryOver(source, count), [geometryOver, source, count]);
  useSharedInstances(geometry, source);
  useLayoutEffect(() => writeInstances(instances, geometry), [instances, geometry]);
  useLayoutEffect(() => () => releaseMultiMeshRows(geometry), [geometry]);
  const instanceUniforms = useInstanceUniformsOrNull();
  const bounds = useMemo(() => boundsOver(source), [boundsOver, source]);
  const placed = useMemo<PartAtInstances>(() => {
    const userData = { ...drawnUserData(layers, instanceUniforms), ...(bounds ? null : boxlessUserData()) };
    return { geometry, bounds, userData, multiMesh: multiMesh.format };
  }, [geometry, bounds, layers, instanceUniforms, multiMesh]);
  return (
    <>
      {instances.frameVersion && <FrameWrite instances={instances} geometry={geometry} />}
      {children(placed)}
    </>
  );
}

/** Writes `instances` again in each frame that moved them, with no React render. */
function FrameWrite({
  instances,
  geometry,
}: {
  instances: MeshInstances;
  geometry: THREE.InstancedBufferGeometry;
}) {
  const [written] = useState(() => ({ version: instances.frameVersion!() }));
  useFrame(() => {
    const version = instances.frameVersion!();
    if (version === written.version) return;
    written.version = version;
    writeInstances(instances, geometry);
  });
  return null;
}

/** @perFrame */
function writeInstances(instances: MeshInstances, geometry: THREE.InstancedBufferGeometry): void {
  instances.write(geometry);
  setMultiMeshRows(geometry, instances.multiMesh.rows());
}

/** The part's own draw and each `next_pass` link and overlay, each at the instances its material makes. */
function PartDraws({
  part,
  draw: { override, overlay, shadow, layers },
  placed,
  perParticle,
}: {
  part: MeshPart;
  draw: ReturnType<typeof useInstanceDrawOr>;
  placed: PartAtInstances;
  perParticle: PartAtInstances | null;
}) {
  const sources = overriddenSources(part.materials, override);
  const primitive = geometryPrimitive(part.geometry);
  const drawExtra: ChainDrawFactory = (spec) => (
    <PassPlacement placed={placed} perParticle={perParticle}>
      {(at) => <ExtraInstancedDraw spec={spec} placed={at} />}
    </PassPlacement>
  );
  return (
    <>
      <PassPlacement placed={placed} perParticle={perParticle}>
        {(at) => (
          <OwnInstancedDraw
            placed={at}
            sources={sources}
            surfaceIndices={part.surfaceIndices}
            shadow={shadow}
          />
        )}
      </PassPlacement>
      <NextPassChain
        sources={sources}
        surfaceIndices={part.surfaceIndices}
        geometry={placed.geometry}
        primitive={primitive}
        godotLayers={layers}
        shadow={shadow}
        draw={drawExtra}
        overlay={overlay}
      />
    </>
  );
}

/** A draw's instances: a particle each for `particle_trails` (render_forward_clustered.cpp:597). */
function PassPlacement({
  placed,
  perParticle,
  children,
}: {
  placed: PartAtInstances;
  perParticle: PartAtInstances | null;
  children: (placed: PartAtInstances) => ReactNode;
}) {
  const [usesParticleTrails, setUsesParticleTrails] = useState(false);
  const at = usesParticleTrails && perParticle ? perParticle : placed;
  return (
    <ParticleTrailsReport.Provider value={perParticle && setUsesParticleTrails}>
      {children(at)}
    </ParticleTrailsReport.Provider>
  );
}

/** The part's own draw at every instance, with the material of each draw group. */
function OwnInstancedDraw({
  placed,
  sources,
  surfaceIndices,
  shadow,
}: {
  placed: PartAtInstances;
  sources: readonly (ScopedReference | undefined)[];
  surfaceIndices?: readonly number[];
  shadow: ShadowCastingEffects;
}) {
  const { multiMesh } = placed;
  const placesDraw = usePlacesDraw(0, surfaceIndices);
  return (
    <InstancedDraw
      placed={placed}
      surfaceCount={sources.length}
      onMount={placesDraw}
      settings={{ ...drawHookProps(shadow), raycast: raycastInstanced }}
    >
      <SurfaceMaterialSlots sources={sources} surfaceIndices={surfaceIndices} multiMesh={multiMesh} />
    </InstancedDraw>
  );
}

/**
 * One `next_pass` link or the overlay at every instance: the instanced draw its part is, at the
 * link's place in the draw order. It casts nothing of its own, so only the colour hooks mount.
 */
function ExtraInstancedDraw({ spec, placed }: { spec: ChainDrawSpec; placed: PartAtInstances }) {
  const { intersectsFrustum, onBeforeRender, onAfterRender } = spec.shadow;
  const placesDraw = usePlacesDraw(spec.ordinal, spec.surfaceIndices);
  return (
    <InstancedDraw
      placed={placed}
      surfaceCount={spec.surfaceCount}
      onMount={placesDraw}
      settings={{ ...extraDrawProps(), intersectsFrustum, onBeforeRender, onAfterRender }}
    >
      <SurfaceMaterialSlot source={spec.source} attach={spec.attach} multiMesh={placed.multiMesh} />
    </InstancedDraw>
  );
}

/** The `onMount` that gives a draw its place among the draws of its instances. */
function usePlacesDraw(pass: number, surfaceIndices: readonly number[] | undefined) {
  return useCallback(
    (object: InstancedObject) => setDrawPlace(object, { pass, surfaceIndices }),
    [pass, surfaceIndices]
  );
}

/**
 * What the own draw and an extra draw of a part set on their object. An absent one keeps three's
 * default: r3f skips a prop that is undefined (9.8.2 `applyProps`).
 */
type InstancedDrawSettings = Partial<ReturnType<typeof drawHookProps> & ReturnType<typeof extraDrawProps>>;

/** Each setting is a named prop, so the element spreads nothing that could hold a material slot. */
function InstancedDraw({
  placed,
  surfaceCount,
  onMount,
  settings,
  children,
}: {
  placed: PartAtInstances;
  /** The draw groups of the draw, which size its invisible starting materials. */
  surfaceCount: number;
  onMount: (object: InstancedObject) => void;
  settings: InstancedDrawSettings;
  children: ReactNode;
}) {
  const { geometry, bounds, userData } = placed;
  const startingMaterial = useOneSurfaceStartingMaterial(surfaceCount);
  const mounted = useMemo(() => mountsAtInstances(placed, onMount), [placed, onMount]);
  const Drawn = drawnTag(geometryPrimitive(geometry));
  return (
    <Drawn
      ref={mounted}
      args={[geometry, startingMaterial]}
      frustumCulled={bounds !== null}
      raycast={settings.raycast}
      castShadow={settings.castShadow}
      receiveShadow={settings.receiveShadow}
      intersectsFrustum={settings.intersectsFrustum}
      onBeforeRender={settings.onBeforeRender}
      onAfterRender={settings.onAfterRender}
      onBeforeShadow={settings.onBeforeShadow}
      onAfterShadow={settings.onAfterShadow}
      userData={userData}
    >
      {children}
    </Drawn>
  );
}

// Not an InstancedMesh: three's instance node bakes the count into the code (r187 `InstanceNode.js`).
type InstancedObject = THREE.Mesh | THREE.Points | THREE.LineSegments;

/** The bounds of every instance go on the object: typed props do not hold them. */
function mountsAtInstances({ bounds }: PartAtInstances, onMount: (object: InstancedObject) => void) {
  return (object: InstancedObject | null) => {
    if (!object) return;
    onMount(object);
    if (bounds) Object.assign(object, bounds);
  };
}
