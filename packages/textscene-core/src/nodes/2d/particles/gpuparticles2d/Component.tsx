import { useMemo, useState } from 'react';
import { transform3DFromTransform2D } from '../../../../godot/math/transform3d';
import type * as THREE from 'three';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useSceneResources } from '../../../../r3f/SceneResourcesContext';
import { CanvasMeshBody } from '../../../../r3f/canvasMesh/CanvasMeshBody';
import { particleCommands } from '../../../../r3f/canvasShader/canvasCommands';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { useCanvasMeshTexture } from '../../../../r3f/canvasMesh/useCanvasMeshTexture';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import { PARTICLE_PROCESS_MATERIAL } from '../../../../resources/materials/particleprocessmaterial';
import { PARTICLES_SHADER_MATERIAL } from '../../../../resources/materials/shadermaterial/particlesKind';
import { useNodeReference, useNodeResource } from '../../../../resources/reading';
import { moduleOf, useLazyModuleState } from '../../../../resources/useLazyModule';
import { processMaterialOf } from '../../../shared/gpuparticles/processMaterial';
import { useCanvasTransform } from '../../../shared/particles2d/emissionTransform';
import { canvasParticles } from './canvasParticles';
import type { DrawnParticles, ParticleCopies } from './drawnParticles';
import { loadParticleEmitter } from './emitterModule';
import type { GPUParticles2DProperties } from './types';

export function GPUParticles2D({ node, children }: NodeComponentProps) {
  const props = node.properties as GPUParticles2DProperties;
  const scope = useSceneResources();
  const texture = useCanvasMeshTexture(props, { reference: useNodeReference(props.texture, scope) });
  const builtIn = useNodeResource(props.processMaterial, PARTICLE_PROCESS_MATERIAL);
  const shader = useNodeResource(props.processMaterial, PARTICLES_SHADER_MATERIAL);
  const process = useMemo(() => processMaterialOf(builtIn, shader), [builtIn, shader]);
  const emitter = moduleOf(useLazyModuleState(loadParticleEmitter, process !== null));
  // A callback ref, not useRef: the emission transform is sampled once the anchor has a world matrix.
  const [anchor, setAnchor] = useState<THREE.Group | null>(null);
  const canvasTransform = useCanvasTransform(anchor, node);
  const emissionTransform = useMemo(
    () => canvasTransform && transform3DFromTransform2D(canvasTransform),
    [canvasTransform]
  );
  const [copied, setCopied] = useState<ParticleCopies | null>(null);
  const { size } = texture;
  const { trailEnabled, trailSections, trailSectionSubdivisions } = props;
  const trail = useMemo(
    () => (trailEnabled ? { sections: trailSections, subdivisions: trailSectionSubdivisions } : null),
    [trailEnabled, trailSections, trailSectionSubdivisions]
  );
  const mesh = useMemo(() => emitter && emitter.particleMesh(size, trail), [emitter, size, trail]);
  useDisposeOnRelease(mesh?.geometry);
  const instances = useMemo(() => copied && canvasParticles(copied.copies), [copied]);
  const surfaces = useMemo(() => {
    if (!emitter || !mesh || !copied || !instances) return null;
    // A trail edit rebuilds the mesh before the next settle copies rows for it.
    if (copied.trailSize !== mesh.trailSize) return null;
    const input: DrawnParticles = { copies: copied.copies, instances, mesh };
    return {
      input,
      useSurfaces: emitter.useParticleSurfaces,
      shadedCommands: () => particleCommands(mesh.geometry, instances, mesh.trailSize),
    };
  }, [emitter, mesh, copied, instances]);
  // Godot adds the particles command before any particle shows (`gpu_particles_2d.cpp:728`).
  return (
    <CanvasMeshBody
      node={node}
      props={props}
      texture={texture}
      withoutTexture="white"
      surfaces={surfaces}
      hasUndrawnCommands
    >
      {/* The emitter's own place in its canvas, which the emission transform samples. */}
      <CanvasItemGroup ref={setAnchor} name={`${node.name}_Emitter`} />
      {emitter && process && emissionTransform && (
        <emitter.ParticleSettle
          properties={props}
          process={process}
          emissionTransform={emissionTransform}
          onCopies={setCopied}
        />
      )}
      {children}
    </CanvasMeshBody>
  );
}
