import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../godot/scene/visualLayers.js';
import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { BlockWords } from '../uniforms/uniformBlock.js';
import type { UniformBufferBlock } from '../template/uniformBufferBlock.js';
import { glClipPosition, vulkanFragCoord, vulkanPointCoord } from '../template/vulkanStage.js';
import { TreeMemo } from '../template/treeMemo.js';
import { bestFitNormalsNode } from './bestFitNormals.js';
import { dfgTextureNode } from './dfgTexture.js';
import { readDirectionalShadowAtlas } from './directionalLights.js';
import { readPositionalShadowAtlas } from './positionalShadows.js';
import { SPECIALISED_MEMBERS } from './effectSpecialisations.js';
import { writeInstanceWords, type DrawnInstance } from './instanceData.js';
import { drawnRepeatOf } from '../pipeline/repeats/repeatedDraw.js';
import { multiMeshBits, PACKED_1, readEachDrawnRows } from './multiMesh.js';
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
    const instances = resources.buffers.uniformBlocksByName.get('instances');
    if (instances)
      readEachDrawnInstance(
        instances,
        /** @perFrame */ (object, frame) => ({
          world: object.matrixWorld,
          layers: instanceLayers(object),
          instanceUniforms: instanceUniformsLocationOf(object),
          gi: instanceGi(spatialDrawOf(frame)),
          fade: instanceFade(object),
          particleTrailSteps: options.multiMesh?.particleTrailSteps,
        })
      );
    if (options.multiMeshRows) readEachDrawnRows(resources, options.multiMeshRows);
  },
  frameColour: ({ stages }) => stages.fragment(),
  bindings: {
    write: writeForwardBindings,
    specialise: specialiseForward,
  },
};

/**
 * A repeated draw's block holds each member's words in draw order (render_forward_clustered.cpp:820-850).
 * @notPerFrame a surface binds its draws once
 */
function readEachDrawnInstance(
  block: UniformBufferBlock,
  instanceOf: (object: THREE.Object3D, frame: NodeFrame) => DrawnInstance
): void {
  const { rowSlots, slots } = block.node;
  const drawnWords = new BlockWords(rowSlots);
  const wordsOf = perObject((_object: THREE.Object3D) => new BlockWords(rowSlots));
  const repeatedWordsOf = perObject((_members: readonly THREE.Object3D[]) => new BlockWords(slots));
  const records = new MemberRecords(drawnWords, instanceOf);
  block.readEachDraw(
    /** @perFrame */ (frame) => {
      const object = frame.object!;
      const members = drawnRepeatOf(object);
      if (members) {
        records.start(frame);
        return writeRepeated(repeatedWordsOf(members), members, records.wordsOf);
      }
      writeInstanceWords(drawnWords, instanceOf(object, frame));
      const words = wordsOf(object);
      if (!sameWords(words.words, drawnWords.words)) words.write(drawnWords.words);
      return words;
    }
  );
}

/** Each member's record of a repeated draw, read through the frame of the draw under way. */
class MemberRecords {
  /** The draw's frame with the member as its object. Written only by `start` and `wordsOf`. */
  private readonly frame = {} as NodeFrame;

  constructor(
    private readonly drawn: BlockWords,
    private readonly instanceOf: (object: THREE.Object3D, frame: NodeFrame) => DrawnInstance
  ) {}

  /** @perFrame */
  start(frame: NodeFrame): void {
    Object.assign(this.frame, frame);
  }

  /** @perFrame */
  readonly wordsOf = (member: THREE.Object3D): Uint32Array => {
    this.frame.object = member;
    writeInstanceWords(this.drawn, this.instanceOf(member, this.frame));
    return this.drawn.words;
  };
}

/**
 * Writes each member's words in turn into `words`, marking only those that changed.
 * @perFrame
 */
function writeRepeated(
  words: BlockWords,
  members: readonly THREE.Object3D[],
  memberWords: (member: THREE.Object3D) => Uint32Array
): BlockWords {
  let recordWords = 0;
  for (let index = 0; index < members.length; index++) {
    const drawn = memberWords(members[index]!);
    recordWords = drawn.length;
    const at = index * recordWords;
    if (sameWordsAt(words.words, at, drawn)) continue;
    words.words.set(drawn, at);
    words.markChanged(at, at + recordWords);
  }
  const filled = members.length * recordWords;
  if (words.filledWords === filled) words.commitChanges();
  else words.refill(filled);
  return words;
}

/** @perFrame */
function sameWordsAt(held: Uint32Array, at: number, drawn: Uint32Array): boolean {
  for (let index = 0; index < drawn.length; index++) if (held[at + index] !== drawn[index]) return false;
  return true;
}

/** @perFrame */
function sameWords(held: Uint32Array, drawn: Uint32Array): boolean {
  for (let index = 0; index < drawn.length; index++) if (held[index] !== drawn[index]) return false;
  return true;
}
