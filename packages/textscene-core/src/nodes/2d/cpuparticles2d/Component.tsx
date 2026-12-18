import { useViewQuality } from '../../../r3f/viewShow/ViewShowContext';
import { useMemo, useState } from 'react';
import type * as THREE from 'three';
import type { Transform2DColumns } from '../../../godot/math/transform2d';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import type { TscnNode } from '../../../parser/types';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { useNodeReference } from '../../../resources/reading';
import { threeMatrixFromTransform2D, transform2DFromThreeMatrix } from '../../../r3f/node2dTransform';
import type { CanvasItemMaterialProperties } from '../../../resources/materials/canvasitemmaterial/types';
import { CanvasMeshBody } from '../../../r3f/canvasMesh/CanvasMeshBody';
import { CanvasItemGroup } from '../../../r3f/components/CanvasItemGroup';
import { useCanvasMeshTexture } from '../../../r3f/canvasMesh/useCanvasMeshTexture';
import type { CanvasSurface } from '../../../r3f/canvasMesh/canvasSurface';
import { multiMeshCommands, type CanvasShaderCommand } from '../../../r3f/canvasShader/canvasCommands';
import type { ImageSize } from '../../../resources/formats/image/imagePixels';
import { canvasInstancesGeometry } from '../../../r3f/meshes/canvasMeshInstances';
import { particlesFlipbook } from '../../../r3f/particlesFlipbook';
import { useEmissionTransform } from '../../shared/particles2d/emissionTransform';
import { poseInstances } from './poseInstances';
import { particleQuad, particleQuadSize } from '../../shared/particles2d/particleQuad';
import {
  useParticleResources,
  type ParticleResourceReferences,
} from '../../shared/cpuparticles/useParticleResources';
import { loadSimulate } from './simulateModule';
import type { RenderedParticle } from './simulate';
import { useSteppedPose } from '../../../r3f/shaderTime/useSteppedPose';
import type { CPUParticles2DProperties } from './types';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import { moduleOf, useLazyModuleState } from '../../../resources/useLazyModule';

const NO_RESOURCES: ParticleResourceReferences = {
  params: [],
  colorRamp: undefined,
  colorInitialRamp: undefined,
};

/** The pose, and where it draws inside the emitter: through the inverse of its emission transform. */
interface PlacedPose {
  /** Every slot in draw order, as the multimesh holds them. */
  readonly slots: readonly RenderedParticle[];
  /** The active slots, which the classic draw copies the quad for. */
  readonly particles: readonly RenderedParticle[];
  readonly placement: Transform2DColumns;
}

interface ParticleInput {
  pose: PlacedPose | null;
  /** The texture's size, or undefined while it draws untextured. */
  size: ImageSize | undefined;
}

export function CPUParticles2D({ node, children }: NodeComponentProps) {
  const props = node.properties as CPUParticles2DProperties;
  const scope = useSceneResources();
  const emitting = useViewQuality().particles && props.emitting;
  // The body loads no maps while the emitter is not emitting, since it draws no surface.
  const reference = useNodeReference(props.texture, scope);
  const texture = useCanvasMeshTexture(props, { reference: emitting ? reference : null });
  // A callback ref, not useRef: the emission transform is sampled once the anchor has a world matrix.
  const [anchor, setAnchor] = useState<THREE.Group | null>(null);
  const pose = useParticlePose(node, anchor, emitting);
  const size = texture.size;
  const surfaces = useMemo(
    () =>
      emitting
        ? {
            input: { pose, size },
            useSurfaces: useParticleSurfaces,
            shadedCommands: () => particleCommands({ pose, size }),
          }
        : null,
    [emitting, pose, size]
  );
  // Godot draws a texture that fails to load as none: its loader leaves the property null, and the
  // multimesh draws with white (`cpu_particles_2d.cpp:1288-1291`).
  return (
    <CanvasMeshBody node={node} props={props} texture={texture} withoutTexture="white" surfaces={surfaces}>
      {/* The emitter's own place in its canvas, which the emission transform samples. */}
      <CanvasItemGroup ref={setAnchor} name={`${node.name}_Emitter`} />
      {children}
    </CanvasMeshBody>
  );
}

/** The pose of an emitting emitter, null until it exists, sampled where `anchor` sits. */
function useParticlePose(
  node: TscnNode,
  anchor: THREE.Object3D | null,
  emitting: boolean
): PlacedPose | null {
  const props = node.properties as CPUParticles2DProperties;
  // An emitter that is not emitting draws nothing, so it samples no transform and reads no curve.
  const emissionTransform = useEmissionTransform(emitting ? anchor : null, props.local_coords, node);
  const { curves, scaleCurves, colorRamp, colorInitialRamp } = useParticleResources(
    emitting
      ? {
          params: props.params,
          scaleCurves: { x: props.scale_curve_x, y: props.scale_curve_y },
          colorRamp: props.color_ramp,
          colorInitialRamp: props.color_initial_ramp,
        }
      : NO_RESOURCES
  );
  const simulate = moduleOf(useLazyModuleState(loadSimulate, emitting));
  const settled = useMemo(
    () =>
      simulate?.settleParticles({
        props,
        curves,
        scaleCurves,
        colorRamp,
        colorInitialRamp,
        emissionTransform,
      }) ?? null,
    [simulate, props, curves, scaleCurves, colorRamp, colorInitialRamp, emissionTransform]
  );
  // At the canvas transform (`renderer_canvas_cull.cpp:267`), by three's inverse as the classic draw.
  const placement = useMemo(
    () => transform2DFromThreeMatrix(threeMatrixFromTransform2D(emissionTransform).invert()),
    [emissionTransform]
  );
  const settledPose = useMemo(
    () => (simulate && settled ? placedPose(simulate.particleSlots(settled), placement) : null),
    [simulate, settled, placement]
  );
  return useSteppedPose(
    settledPose,
    simulate && settled
      ? (delta) =>
          simulate.advanceParticles(settled, delta)
            ? placedPose(simulate.particleSlots(settled), placement)
            : null
      : null
  );
}

function placedPose(slots: RenderedParticle[], placement: Transform2DColumns): PlacedPose {
  return { slots, particles: slots.filter(({ active }) => active), placement };
}

/** `canvas_item_add_multimesh` of the pose, a particle an instance (`cpu_particles_2d.cpp:1293`). */
function particleCommands({ pose, size }: ParticleInput): CanvasShaderCommand[] {
  if (!pose) return [];
  return multiMeshCommands(
    [particleQuad(...particleQuadSize(size))],
    poseInstances(pose.slots),
    pose.placement
  );
}

/** The texture quad copied for each particle in pose order, or null until the pose exists and for none. */
function useParticleSurfaces(
  { pose, size }: ParticleInput,
  material: CanvasItemMaterialProperties | null
): readonly CanvasSurface[] | null {
  const flipbook = useMemo(() => particlesFlipbook(material), [material]);
  // The normal map turns with the canvas basis, not the emitter's (`canvas.glsl:708`).
  const canvasPlacement = useMemo(() => pose && threeMatrixFromTransform2D(pose.placement), [pose]);
  // An unset ViewportTexture reports size 0, so its quads have no area (`viewport.cpp:156-160`).
  const [width, height] = particleQuadSize(size);
  const geometry = useMemo(
    () =>
      pose && pose.particles.length > 0
        ? canvasInstancesGeometry(particleQuad(width, height), poseInstances(pose.particles), flipbook)
        : null,
    [pose, width, height, flipbook]
  );
  useDisposeOnRelease(geometry);

  // Each particle has its own colour and alpha, and each quad is wound by its own transform's
  // determinant. The canvas-item facing draws the mesh once, in index order, so a mirrored particle
  // composites in emission order.
  return useMemo(
    () =>
      geometry && canvasPlacement
        ? [{ geometry, vertexColors: 'instance' as const, matrix: canvasPlacement }]
        : null,
    [geometry, canvasPlacement]
  );
}
