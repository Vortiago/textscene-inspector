import { useViewQuality } from '../../../../r3f/viewShow/ViewShowContext';
import { useMemo, useRef, useState } from 'react';
import { transform3DFromTransform2D } from '../../../../godot/math/transform3d';
import type * as THREE from 'three';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useSceneResources } from '../../../../r3f/SceneResourcesContext';
import { CanvasMeshBody } from '../../../../r3f/canvasMesh/CanvasMeshBody';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { useCanvasMeshTexture } from '../../../../r3f/canvasMesh/useCanvasMeshTexture';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import { PARTICLE_PROCESS_MATERIAL } from '../../../../resources/materials/particleprocessmaterial';
import { PARTICLES_SHADER_MATERIAL } from '../../../../resources/materials/shadermaterial/particlesKind';
import { useNodeReference, useNodeResource } from '../../../../resources/reading';
import { moduleOf, useLazyModuleState } from '../../../../resources/useLazyModule';
import { processMaterialOf } from '../../../shared/gpuparticles/processMaterial';
import { useCanvasTransform } from '../../../shared/particles2d/emissionTransform';
import { shadedParticleQuad } from '../../../shared/particles2d/particleQuad';
import { liveCanvasCommands } from '../../../shared/particles2d/liveCanvasParticles';
import type { DrawnParticles, ParticleCopies } from './drawnParticles';
import { loadParticleEmitter } from './emitterModule';
import type { GPUParticles2DProperties } from './types';

export function GPUParticles2D({ node, children }: NodeComponentProps) {
  const props = node.properties as GPUParticles2DProperties;
  const scope = useSceneResources();
  const { particles } = useViewQuality();
  const reference = useNodeReference(props.texture, scope);
  const texture = useCanvasMeshTexture(props, { reference: particles ? reference : null });
  const processMaterial = particles ? props.processMaterial : undefined;
  const builtIn = useNodeResource(processMaterial, PARTICLE_PROCESS_MATERIAL);
  const shader = useNodeResource(processMaterial, PARTICLES_SHADER_MATERIAL);
  const process = useMemo(() => processMaterialOf(builtIn, shader), [builtIn, shader]);
  const emitter = moduleOf(useLazyModuleState(loadParticleEmitter, particles && process !== null));
  // A callback ref, not useRef: the emission transform is sampled once the anchor has a world matrix.
  const [anchor, setAnchor] = useState<THREE.Group | null>(null);
  const pixelsRef = useRef<THREE.Group>(null);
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
  const surfaces = useMemo(() => {
    if (!emitter || !mesh || !copied) return null;
    // A trail edit rebuilds the mesh before the next settle copies rows for it.
    if (copied.trailSize !== mesh.trailSize) return null;
    const input: DrawnParticles = { rows: copied.rows, mesh };
    return {
      input,
      useSurfaces: emitter.useParticleSurfaces,
      // `canvas_item_add_particles` under a canvas_item shader: `trailSize` copied rows a particle.
      shadedCommands: () =>
        liveCanvasCommands(trail ? mesh.geometry : shadedParticleQuad(texture), copied.rows, mesh.trailSize),
    };
  }, [emitter, mesh, copied, trail, texture]);
  // Godot adds the particles command before any particle shows (`gpu_particles_2d.cpp:728`).
  return (
    <CanvasMeshBody
      pixelsRef={pixelsRef}
      node={node}
      props={props}
      texture={texture}
      withoutTexture="white"
      surfaces={surfaces}
      hasUndrawnCommands={particles}
    >
      {/* The emitter's own place in its canvas, which the emission transform samples. */}
      <CanvasItemGroup ref={setAnchor} name={`${node.name}_Emitter`} />
      {emitter && process && emissionTransform && anchor && (
        <emitter.ParticleSettle
          anchor={anchor}
          draw={pixelsRef}
          properties={props}
          process={process}
          emissionTransform={emissionTransform}
          textureSize={size}
          onCopies={setCopied}
        />
      )}
      {children}
    </CanvasMeshBody>
  );
}
