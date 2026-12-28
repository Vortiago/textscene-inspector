import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { scenePassesOf, type ScenePass, type SceneWork } from '../pipeline/scenePass.js';
import { casterCameraNow } from '../pipeline/shadowCasters.js';
import { BindingTargets } from '../uniforms/bindingTable.js';
import type { DrawHooks, TemplateUniforms } from '../template/templateUniforms.js';
import type { BlockMemberWriter, TemplateBlock } from '../template/templateBlock.js';
import { PassTextures } from '../uniforms/passTextures.js';
import { restoreAfterNestedDraw } from './nestedMaterial.js';
import { spatialPassKind } from './drawnScene.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SceneBindings, SceneTargets } from './spatialTemplate.js';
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
  uniforms: number;
  textures: number;
  blocks: number;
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
    this.resume(spatial, scene, stamp, pass);
  }

  /** A nested draw can have replaced the material's plain uniforms and samplers. @perFrame */
  resume(
    spatial: TranspiledSpatial,
    scene: SpatialScene,
    stamp: object,
    pass: ScenePass,
    interrupted = false
  ): void {
    const material = materialOf(spatial.drawHooks);
    const link = material.passes(pass.slot);
    const first = interrupted || material.current !== link || link.stamp !== stamp || changed(link, spatial);
    if (first) material.textures.begin();
    else material.textures.restore();
    const targets = interrupted ? resumedTargets(spatial, link) : undefined;
    this.writeBindings(spatial, scene, stamp, pass, first ? material.textures : null, targets);
    if (first) material.textures.releaseUnused();
    material.current = link;
    link.stamp = stamp;
    remember(link, spatial);
  }

  /** A later declaration needs the same scene without starting a new draw. @perFrame */
  writeBindings(
    spatial: TranspiledSpatial,
    scene: SpatialScene,
    stamp: object,
    pass: ScenePass,
    textures: PassTextures | null,
    targets?: SceneTargets
  ): void {
    let writers = this.written !== stamp ? this.writers : null;
    if ((textures || targets) && this.blocks.size < spatial.bindings.passBlocks.length)
      writers = this.addBlocks(spatial, writers);
    spatial.bindings.write(spatial, scene, writers, textures?.bind ?? null, pass, targets);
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
  passes: perObject((_slot: object): PassLink => ({ stamp: null, uniforms: 0, blocks: 0, textures: 0 })),
  current: null as PassLink | null,
  textures: new PassTextures(),
}));

/** @perFrame */
function changed(link: PassLink, spatial: TranspiledSpatial): boolean {
  return (
    link.uniforms !== spatial.uniforms.size ||
    link.blocks !== spatial.blocks.size ||
    link.textures !== spatial.textures.size
  );
}

/** @perFrame */
function remember(link: PassLink, spatial: TranspiledSpatial): void {
  link.uniforms = spatial.uniforms.size;
  link.blocks = spatial.blocks.size;
  link.textures = spatial.textures.size;
}

/** @notPerFrame the template appends names in declaration order */
function added<T>(all: ReadonlyMap<string, T>, known: number): ReadonlyMap<string, T> {
  const result = new Map<string, T>();
  let index = 0;
  for (const [name, target] of all) {
    if (index++ >= known) result.set(name, target);
  }
  return result;
}

/** @notPerFrame a stage has added declarations after the host supplied its scene */
function newTargets(spatial: TranspiledSpatial, link: PassLink): SceneTargets {
  return {
    uniforms: added(spatial.uniforms, link.uniforms),
    textures: added(spatial.textures, link.textures),
    blocks: added(spatial.blocks, link.blocks),
  };
}

// A nested draw saves the original uniforms, including matrices the hook can edit in place.
const retainedOf = perObject(({ blocks, textures }: TranspiledSpatial): SceneTargets => ({
  blocks,
  textures,
  uniforms: new Map(),
}));

/** Even if the nested draw failed, rebind the samplers and new uniforms. @perFrame */
function resumedTargets(spatial: TranspiledSpatial, link: PassLink): SceneTargets {
  if (link.uniforms === spatial.uniforms.size) return retainedOf(spatial);
  return targetsWithNewUniforms(spatial, link);
}

/** @notPerFrame the inner draw declared new uniforms */
function targetsWithNewUniforms(spatial: TranspiledSpatial, link: PassLink): SceneTargets {
  return {
    blocks: spatial.blocks,
    textures: spatial.textures,
    uniforms: added(spatial.uniforms, link.uniforms),
  };
}

/** @notPerFrame link the blocks before the host can take a reference to their members */
export function linkSpatialBlocks(uniforms: TemplateUniforms, spatial: TranspiledSpatial): void {
  const { bindings } = spatial;
  const material = materialOf(uniforms.drawHooks);
  restoreAfterNestedDraw(spatial, material.textures);
  // A nested draw can use the same material between the hook and the upload.
  uniforms.linkBlocks(bindings.passBlocks, (frame, interrupted) => {
    const pass = scenePassesOf(frame).current()?.active;
    if (!pass || (!interrupted && !material.current)) return;
    const { scene, stamp } = recordOf(pass);
    const link = material.current?.stamp === stamp ? material.current : material.passes(pass.slot);
    if (!scene || link.stamp !== stamp) return;
    const blocks = layoutsOf(pass.slot)(bindings);
    if (interrupted || link !== material.current) {
      blocks.resume(spatial, scene, stamp, pass, interrupted);
    } else if (changed(link, spatial)) {
      const targets = newTargets(spatial, link);
      const textures = targets.textures.size ? material.textures : null;
      blocks.writeBindings(spatial, scene, stamp, pass, textures, targets);
      textures?.releaseUnused();
      remember(link, spatial);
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
    material.textures.clear();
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
