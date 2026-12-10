import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../godot/scene/visualLayers.js';
import type * as THREE from 'three';
import type { ProgramResources } from '../template/emitTemplate.js';
import { glClipPosition, vulkanFragCoord, vulkanPointCoord } from '../template/vulkanStage.js';
import { TreeMemo } from '../template/treeMemo.js';
import { bestFitNormalsNode } from './bestFitNormals.js';
import { dfgTextureNode } from './dfgTexture.js';
import { readDirectionalShadowAtlas } from './directionalLights.js';
import { readPositionalShadowAtlas } from './positionalShadows.js';
import { SPECIALISED_MEMBERS } from './effectSpecialisations.js';
import { instanceWords } from './instanceData.js';
import { multiMeshBits, PACKED_1 } from './multiMesh.js';
import { NO_GI, prepareLightmapTextures } from './lightmaps.js';
import { instanceUniformsLocationOf } from '../uniforms/instanceSlots.js';
import { COLOR_PASS_LIGHTMAP, PACKED_SPECIALISATION_DEFAULTS } from './packedSpecialisation.js';
import { radianceOctmapNode } from './sceneSky.js';
import { SCENE_DATA } from './sceneDataBlock.js';
import { FORWARD_BUFFERS_APART, REFLECTION_ATLAS, reflectionAtlasNode } from './sceneElements.js';
import { spatialDrawOf, specialiseForward, writeForwardBindings } from './spatialBindings.js';
import type { SpatialTemplate } from './spatialTemplate.js';
import { fogVolumeTextureNode } from '../pipeline/fogVolumeTextureNode.js';

/** The template Forward+ draws a spatial shader with, as Godot's Vulkan driver builds it. */
export const FORWARD_TEMPLATE: SpatialTemplate = {
  // The colour pass with no pass flags: no defines (`scene_shader_forward_clustered.cpp:640-690`).
  colour: {
    shaderType: 'spatial',
    template: 'forward_clustered/scene_forward_clustered.glsl',
    defines: '',
    memo: new TreeMemo(),
    specialisedMembers: SPECIALISED_MEMBERS,
    buffersApart: FORWARD_BUFFERS_APART,
  },
  // `SHADER_VERSION_DEPTH_PASS` (`scene_shader_forward_clustered.cpp:644`).
  depthDefines: '\n#define MODE_RENDER_DEPTH\n',
  // `SHADER_VERSION_DEPTH_PASS_DP` (`scene_shader_forward_clustered.cpp:645`).
  paraboloidDefines: '\n#define MODE_RENDER_DEPTH\n#define MODE_DUAL_PARABOLOID\n',
  // `SHADER_VERSION_DEPTH_PASS_WITH_NORMAL_AND_ROUGHNESS` (`scene_shader_forward_clustered.cpp:646`).
  normalRoughnessDefines: '\n#define MODE_RENDER_DEPTH\n#define MODE_RENDER_NORMAL_ROUGHNESS\n',
  // `SHADER_COLOR_PASS_FLAG_SEPARATE_SPECULAR` (`scene_shader_forward_clustered.cpp:657`).
  separateSpecularDefines: '\n#define MODE_SEPARATE_SPECULAR\n',
  clip: {
    position: (vertex, clip, step) => glClipPosition(vertex, clip, { step, rows: 'camera' }),
    fragCoord: (clip) => vulkanFragCoord(clip, 'camera'),
    pointCoord: vulkanPointCoord,
  },
  // RD fills a colour uniform in linear (storage_rd/material_storage.cpp:45).
  usesLinearColors: true,
  prepassThreshold: `${SCENE_DATA}.opaque_prepass_threshold`,
  prepare(resources, options) {
    resources.textures.set('dfg', dfgTextureNode());
    resources.textures.set('best_fit_normal_texture', bestFitNormalsNode());
    resources.textures.set('radiance_octmap', radianceOctmapNode());
    resources.textures.set(REFLECTION_ATLAS, reflectionAtlasNode());
    resources.textures.set('volumetric_fog_texture', fogVolumeTextureNode());
    prepareLightmapTextures(resources.textures);
    resources.uniforms.specialisation(COLOR_PASS_LIGHTMAP, 'bool', false);
    readDirectionalShadowAtlas(resources.textures, options.storedDepthRead!);
    // The positional colour holds two bytes that the GPU filters at 8 bits, so it filters by hand.
    readPositionalShadowAtlas(resources.textures, 'fetched');
    // Godot's default specialisation before the first emit (`render_forward_clustered.cpp:4968-4987`).
    for (const [name, value] of PACKED_SPECIALISATION_DEFAULTS)
      resources.uniforms.presetSpecialisation(name, value);
    resources.uniforms.presetSpecialisation(PACKED_1, multiMeshBits(options.multiMesh));
  },
  // `SHADER_COLOR_PASS_FLAG_LIGHTMAP` (`scene_shader_forward_clustered.cpp:658`).
  colourDefines: (specialisations) =>
    specialisations.get(COLOR_PASS_LIGHTMAP)?.value === true ? '\n#define USE_LIGHTMAP\n' : '',
  /** @notPerFrame a surface binds its draws once */
  bindDraws(resources, options) {
    const instanceLayers = options.instanceLayers ?? (() => GODOT_DEFAULT_VISUAL_LAYERS);
    const instanceGi = options.instanceGi ?? (() => NO_GI);
    const instanceFade = options.instanceFade ?? (() => 1);
    resources.buffers.byName.get('instances')?.writeEachDraw(
      /** @perFrame */ (object, frame) =>
        instanceWords({
          world: object.matrixWorld,
          layers: instanceLayers(object),
          instanceUniforms: instanceUniformsLocationOf(object),
          gi: instanceGi(spatialDrawOf(frame)),
          fade: instanceFade(object),
          particleTrailSteps: options.multiMesh?.particleTrailSteps,
        })
    );
    if (options.multiMeshRows) writeEachDrawnRows(resources, options.multiMeshRows);
  },
  frameColour: ({ stages }) => stages.fragment(),
  bindings: {
    write: writeForwardBindings,
    specialise: specialiseForward,
  },
};

/**
 * Writes each draw's MultiMesh `transforms` buffer (`mesh_storage.cpp:1543-1598`) when it changes.
 * @notPerFrame a surface binds its draws once
 */
function writeEachDrawnRows(
  resources: ProgramResources,
  rowsOf: (object: THREE.Object3D) => Uint32Array | null
): void {
  let written: Uint32Array | null = null;
  resources.buffers.byName.get('transforms')?.writeEachDraw(
    /** @perFrame */ (object) => {
      const rows = rowsOf(object);
      if (!rows || rows === written) return null;
      return (written = rows);
    }
  );
}
