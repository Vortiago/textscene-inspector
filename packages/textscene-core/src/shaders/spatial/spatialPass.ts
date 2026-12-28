import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { scenePassesOf, type ScenePass, type SceneWork } from '../pipeline/scenePass.js';
import { casterCameraNow } from '../pipeline/shadowCasters.js';
import { BindingTargets } from '../uniforms/bindingTable.js';
import type { DrawHooks, TemplateUniforms } from '../template/templateUniforms.js';
import type { BlockMemberWriter, TemplateBlock } from '../template/templateBlock.js';
import { spatialPassKind } from './drawnScene.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SceneBindings, SceneWriters } from './spatialTemplate.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** The list of draws that shares a scene. The program key and the draw hook both ask for it. @perFrame */
export function spatialPassOf(frame: NodeFrame | null, spatial: TranspiledSpatial): ScenePass | null {
  if (!frame?.camera || !frame.material) return null;
  const list = scenePassesOf(frame).current();
  if (!list) return null;
  const camera = casterCameraNow() ?? frame.camera;
  return list.take(spatialPassKind(spatial, frame.material), camera, frame);
}

/** A pass holds the host's record only until its last draw. The buffers keep only the stamp. */
const recordOf = perObject((_pass: ScenePass) => ({ scene: null as SpatialScene | null, stamp: {} }));

/** One packed copy of the block for a pass slot. */
interface PassBlock {
  readonly layout: TemplateBlock;
  readonly draws: PassBlocks;
  packed: boolean;
}

interface PassLink {
  stamp: object | null;
  size: number;
}

/** The scene blocks of one template in one pass slot. */
class PassBlocks {
  count = 0;
  private readonly blocks = new Map<string, PassBlock>();
  private readonly addedWriters = new Map<string, BlockMemberWriter>();
  private readonly writers: Map<string, BlockMemberWriter> = new BindingTargets<BlockMemberWriter>();
  private written: object | null = null;

  /** @perFrame */
  write(spatial: TranspiledSpatial, scene: SpatialScene, stamp: object, pass: ScenePass): void {
    this.count++;
    const material = materialOf(spatial.drawHooks);
    const link = material.passes(pass.slot);
    const first = material.current !== link || link.stamp !== stamp || link.size !== spatial.uniforms.size;
    this.writeBindings(spatial, scene, stamp, pass, first);
    material.current = link;
    link.stamp = stamp;
    link.size = spatial.uniforms.size;
  }

  /** A later declaration needs the same scene without starting a new draw. @perFrame */
  writeBindings(
    spatial: TranspiledSpatial,
    scene: SpatialScene,
    stamp: object,
    pass: ScenePass,
    first: boolean,
    uniforms?: SceneWriters
  ): void {
    let writers = this.written !== stamp ? this.writers : null;
    if (first && this.blocks.size < spatial.bindings.passBlocks.length)
      writers = this.addBlocks(spatial, writers);
    spatial.bindings.write(spatial, scene, writers, first, pass, uniforms);
    if (writers) {
      if (writers === this.addedWriters) this.addedWriters.clear();
      // Tables share scratch. Pack before another view can overwrite it.
      this.blocks.forEach(this.written === stamp ? packAdded : pack, pass.work);
      this.written = stamp;
    }
  }

  /** @perFrame */
  block(name: string): PassBlock | undefined {
    return this.blocks.get(name);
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
    this.blocks.set(name, { layout: shared, draws: this, packed: false });
    for (const [key, writer] of shared.writers) {
      this.writers.set(key, writer);
      if (writers !== this.writers) writers.set(key, writer);
    }
  }
}

/** @perFrame */
function pack(this: SceneWork, block: PassBlock): void {
  block.layout.packPass();
  block.packed = true;
  this.packedBlocks++;
}

/** @perFrame */
function packAdded(this: SceneWork, block: PassBlock): void {
  if (!block.packed) pack.call(this, block);
}

// Templates with different layouts or light lists need separate copies of the same named block.
const layoutsOf = perObject((_slot: object) => perObject((_template: SceneBindings) => new PassBlocks()));

const materialOf = perObject((_hooks: DrawHooks) => ({
  // Keep the outer draw linked when the same material draws another view.
  passes: perObject((_slot: object): PassLink => ({ stamp: null, size: -1 })),
  current: null as PassLink | null,
}));

/**
 * TemplateUniforms appends names in declaration order. A hook can have edited an earlier uniform.
 * @notPerFrame only when a program declares new uniforms after the host has supplied its scene
 */
function addedUniforms(spatial: TranspiledSpatial, known: number): SceneWriters {
  const added = new Map<string, BlockMemberWriter>();
  let index = 0;
  for (const [name, uniform] of spatial.uniforms) {
    if (index++ >= known) added.set(name, uniform);
  }
  return added;
}

/** @notPerFrame link the blocks before the host can take a reference to their members */
export function linkSpatialBlocks(uniforms: TemplateUniforms, spatial: TranspiledSpatial): void {
  const { bindings } = spatial;
  const material = materialOf(uniforms.drawHooks);
  // A nested draw can use the same material between the hook and the upload.
  uniforms.linkBlocks(bindings.passBlocks, (frame) => {
    const pass = scenePassesOf(frame).current()?.active;
    if (!pass || !material.current) return;
    const { scene, stamp } = recordOf(pass);
    const link = material.current.stamp === stamp ? material.current : material.passes(pass.slot);
    if (!scene || link.stamp !== stamp) return;
    const blocks = layoutsOf(pass.slot)(bindings);
    if (link.size !== spatial.uniforms.size) {
      blocks.writeBindings(spatial, scene, stamp, pass, true, addedUniforms(spatial, link.size));
      link.size = spatial.uniforms.size;
    }
    return blocks;
  });
}

/** Draws in a pass reuse the scene blocks until the host supplies a different record. @perFrame */
export function writeScenePass(spatial: TranspiledSpatial, scene: SpatialScene): void {
  const pass = spatialPassOf(spatial.drawHooks.currentFrame(), spatial);
  if (!pass) {
    const material = materialOf(spatial.drawHooks);
    material.current = null;
    spatial.bindings.write(spatial, scene);
    return;
  }
  const record = recordOf(pass);
  if (record.scene !== scene) {
    record.scene = scene;
    record.stamp = {};
  }
  const blocks = layoutsOf(pass.slot)(spatial.bindings);
  blocks.write(spatial, scene, record.stamp, pass);
  spatial.drawHooks.useBlocks(blocks);
}
