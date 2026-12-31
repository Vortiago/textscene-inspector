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
import { useCanvasMeshTexture, type CanvasMeshTexture } from '../../../r3f/canvasMesh/useCanvasMeshTexture';
import type { CanvasSurface } from '../../../r3f/canvasMesh/canvasSurface';
import type { CanvasShaderCommand } from '../../../r3f/canvasShader/canvasCommands';
import type { ImageSize } from '../../../resources/formats/image/imagePixels';
import { MergedCanvasInstances } from '../../../r3f/meshes/canvasMeshInstances';
import { particlesFlipbook } from '../../../r3f/particlesFlipbook';
import { useEmissionTransform } from '../../shared/particles2d/emissionTransform';
import { writePoseRows } from './poseRows';
import { particleQuad, particleQuadSize, shadedParticleQuad } from '../../shared/particles2d/particleQuad';
import {
  useParticleResources,
  type ParticleResourceReferences,
} from '../../shared/cpuparticles/useParticleResources';
import { loadSimulate, type SimulateModule } from './simulateModule';
import type { SettledParticles } from './simulate';
import { useFrame } from '@react-three/fiber';
import { canvasShaderTime } from '../../../r3f/shaderTime/canvasShaderTime';
import { withFrameStep } from '../../../r3f/frameProfile/frameProfile';
import { POSE_WRITE_PRIORITY, type LiveRows } from '../../shared/particles3d/liveRows';
import { liveCanvasCommands, useLiveCanvasSurfaces } from '../../shared/particles2d/liveCanvasParticles';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';
import type { CPUParticles2DProperties } from './types';
import { moduleOf, useLazyModuleState } from '../../../resources/useLazyModule';

const NO_RESOURCES: ParticleResourceReferences = {
  params: [],
  colorRamp: undefined,
  colorInitialRamp: undefined,
};

/** The emitter's rows, which each stepped frame writes again, and where they draw inside the emitter. */
interface PlacedPose {
  /** Every slot in draw order, as the multimesh holds them. */
  readonly live: LiveRows;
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
            shadedCommands: () => particleCommands(pose, texture),
          }
        : null,
    [emitting, pose, size, texture]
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
  const stepped = useMemo(
    () => (simulate && settled ? steppedPose(simulate, settled, placement) : null),
    [simulate, settled, placement]
  );
  useFrame(({ gl }) => {
    const { step } = canvasShaderTime(gl);
    if (!stepped || step <= 0) return;
    stepped.delta = step;
    withFrameStep(gl, 'Particles', stepPose, stepped);
  }, POSE_WRITE_PRIORITY);
  return stepped?.pose ?? null;
}

/** The pose and what each frame steps it with. */
interface SteppedPose {
  readonly pose: PlacedPose;
  readonly simulate: SimulateModule;
  readonly settled: SettledParticles;
  delta: number;
}

function steppedPose(
  simulate: SimulateModule,
  settled: SettledParticles,
  placement: Transform2DColumns
): SteppedPose {
  const live = { rows: new Float32Array(settled.input.props.amount * PARTICLE_INSTANCE_FLOATS), version: 0 };
  writePoseRows(simulate.particleSlots(settled), live.rows);
  return { pose: { live, placement }, simulate, settled, delta: 0 };
}

/**
 * Steps the emitter through the frame (`cpu_particles_2d.cpp:651-681`) and writes its rows again.
 * @perFrame
 */
function stepPose({ pose, simulate, settled, delta }: SteppedPose): void {
  if (!simulate.advanceParticles(settled, delta)) return;
  writePoseRows(simulate.particleSlots(settled), pose.live.rows);
  pose.live.version++;
}

/** `canvas_item_add_multimesh` of the pose, a particle an instance (`cpu_particles_2d.cpp:1293`). */
function particleCommands(pose: PlacedPose | null, texture: CanvasMeshTexture): CanvasShaderCommand[] {
  if (!pose) return [];
  return liveCanvasCommands(shadedParticleQuad(texture), pose.live, 1, pose.placement);
}

/** The texture quad copied for each particle slot in pose order, or null until the pose exists. */
function useParticleSurfaces(
  { pose, size }: ParticleInput,
  material: CanvasItemMaterialProperties | null
): readonly CanvasSurface[] | null {
  const flipbook = useMemo(() => particlesFlipbook(material), [material]);
  // The normal map turns with the canvas basis, not the emitter's (`canvas.glsl:708`).
  const canvasPlacement = useMemo(() => pose && threeMatrixFromTransform2D(pose.placement), [pose]);
  // An unset ViewportTexture reports size 0, so its quads have no area (`viewport.cpp:156-160`).
  const [width, height] = particleQuadSize(size);
  const live = pose?.live ?? NO_ROWS;
  const drawn = useMemo(
    () =>
      new MergedCanvasInstances(
        particleQuad(width, height),
        live.rows.length / PARTICLE_INSTANCE_FLOATS,
        true,
        flipbook
      ),
    [live, width, height, flipbook]
  );
  // One mesh in index order, so a mirrored particle composites in emission order like Godot's.
  const surfaces = useLiveCanvasSurfaces(live, drawn, canvasPlacement ?? undefined);
  return pose ? surfaces : null;
}

/** The rows of no pose, which draw nothing. */
const NO_ROWS: LiveRows = { rows: new Float32Array(0), version: 0 };
