import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { scenePassesOf, type ScenePass } from '../pipeline/scenePass.js';
import { casterCameraNow } from '../pipeline/shadowCasters.js';
import type { BlockMemberWriter, TemplateBlock } from '../template/templateBlock.js';
import { spatialPassKind } from './drawnScene.js';
import type { BlockWords } from '../uniforms/uniformBlock.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SceneBindings } from './spatialTemplate.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** The list of draws that shares a scene. The program key and the draw hook both ask for it. @perFrame */
export function spatialPassOf(frame: NodeFrame | null, spatial: TranspiledSpatial): ScenePass | null {
  if (!frame?.camera || !frame.material) return null;
  const list = scenePassesOf(frame).current();
  if (!list) return null;
  const camera = casterCameraNow() ?? frame.camera;
  return list.take(spatialPassKind(spatial, frame.material), camera, frame.scene);
}

/** A pass holds the host's record only until its last draw. The buffers keep only the stamp. */
const recordOf = perObject((_pass: ScenePass) => ({ scene: null as SpatialScene | null, stamp: {} }));

/** One packed copy of the block for a pass slot. */
interface PassBlock {
  readonly layout: TemplateBlock;
  packed?: BlockWords;
}

/** The scene blocks of one template in one pass slot. */
class PassBlocks {
  private readonly blocks = new Map<string, PassBlock>();
  private readonly addedWriters = new Map<string, BlockMemberWriter>();
  private readonly writers = new Map<string, BlockMemberWriter>();
  private written: object | null = null;

  /** @perFrame */
  write(spatial: TranspiledSpatial, scene: SpatialScene, stamp: object, pass: ScenePass): void {
    const material = materialOf(spatial);
    const first = material.stamp !== stamp || material.size !== spatial.uniforms.size;
    let writers = this.written !== stamp ? this.writers : null;
    if (first) {
      if (material.size !== spatial.uniforms.size) linkBlocks(spatial);
      if (this.blocks.size < spatial.bindings.passBlocks.length) writers = this.addBlocks(spatial, writers);
    }
    spatial.bindings.write(spatial, scene, writers, first, pass);
    if (writers) {
      if (writers === this.addedWriters) this.addedWriters.clear();
      // Tables share scratch. Pack before another view can overwrite it.
      this.blocks.forEach(this.written === stamp ? packAdded : pack);
      this.written = stamp;
    }
    material.stamp = stamp;
    material.size = spatial.uniforms.size;
  }

  /** @perFrame */
  words(name: string): BlockWords | undefined {
    return this.blocks.get(name)?.packed;
  }

  /** A later program can declare another block, such as Compatibility's shadow rows. @perFrame */
  private addBlocks(
    spatial: TranspiledSpatial,
    writers: Map<string, BlockMemberWriter> | null
  ): Map<string, BlockMemberWriter> | null {
    const { passBlocks } = spatial.bindings;
    for (let i = 0; i < passBlocks.length; i++) {
      const name = passBlocks[i]!;
      if (this.blocks.has(name)) continue;
      const block = spatial.blocks.get(name);
      if (!block) continue;
      writers ??= this.addedWriters;
      this.add(name, block, writers);
    }
    return writers;
  }

  /** @notPerFrame the first declaration of a block in a pass slot */
  private add(name: string, block: TemplateBlock, writers: Map<string, BlockMemberWriter>): void {
    const shared = block.sameLayout();
    this.blocks.set(name, { layout: shared });
    for (const [key, writer] of shared.writers) {
      this.writers.set(key, writer);
      if (writers !== this.writers) writers.set(key, writer);
    }
  }
}

/** @perFrame */
function pack(block: PassBlock): void {
  block.packed = block.layout.words();
}

/** @perFrame */
function packAdded(block: PassBlock): void {
  if (!block.packed) pack(block);
}

const materialOf = perObject((_spatial: TranspiledSpatial) => ({
  stamp: null as object | null,
  size: -1,
}));

// Forward+ and Compatibility both name a scene_data_block, with different layouts.
const layoutsOf = perObject((_slot: object) => perObject((_template: SceneBindings) => new PassBlocks()));

/**
 * Read at bind time. A nested draw can use the same material between the hook and the upload.
 * @notPerFrame a program links each declared block once
 */
function linkBlocks({ bindings, blocks }: TranspiledSpatial): void {
  for (const name of bindings.passBlocks) {
    const block = blocks.get(name);
    if (!block?.readsOwnWords()) continue;
    block.readEachDraw((frame) => {
      const pass = scenePassesOf(frame).current()?.active;
      return (pass && layoutsOf(pass.slot)(bindings).words(name)) ?? block.words();
    });
  }
}

/** Draws in a pass reuse the scene blocks until the host supplies a different record. @perFrame */
export function writeScenePass(spatial: TranspiledSpatial, scene: SpatialScene): void {
  const pass = spatialPassOf(spatial.drawHooks.currentFrame(), spatial);
  if (!pass) {
    const material = materialOf(spatial);
    material.stamp = null;
    spatial.bindings.write(spatial, scene, spatial.uniforms, true);
    return;
  }
  const record = recordOf(pass);
  if (record.scene !== scene) {
    record.scene = scene;
    record.stamp = {};
  }
  layoutsOf(pass.slot)(spatial.bindings).write(spatial, scene, record.stamp, pass);
}
