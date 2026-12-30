import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { scenePassesOf, type ScenePass, type SceneWork } from '../pipeline/scenePass.js';
import { StatePerRender } from '../pipeline/statePerRender.js';
import { casterCameraNow } from '../pipeline/shadowCasters.js';
import { BindingTargets } from '../uniforms/bindingTable.js';
import type { DrawHooks, TemplateUniforms } from '../template/templateUniforms.js';
import type { BlockMemberWriter, PassBlock, SharedBlock, TemplateBlock } from '../template/templateBlock.js';
import { PassTextures } from '../uniforms/passTextures.js';
import { restoreAfterNestedDraw } from './nestedMaterial.js';
import { spatialPassKind } from './drawnScene.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SceneBindings, SceneTargets, SceneWrite } from './spatialTemplate.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** The list of draws that shares a scene. The program key and the draw hook both ask for it. @perFrame */
export function spatialPassOf(frame: NodeFrame | null, spatial: TranspiledSpatial): ScenePass | null {
  if (!frame?.camera || !frame.material) return null;
  const list = scenePassesOf(frame).current();
  if (!list) return null;
  const camera = casterCameraNow() ?? frame.camera;
  return list.take(spatialPassKind(spatial, frame.material), camera, frame);
}

/** Only a pass holds the scene. Materials and their blocks keep only its stamp. */
interface WrittenScene extends SceneWrite {
  readonly work: SceneWork;
  readonly stamp: object;
  readonly isShared: boolean;
}

const recordOf = perObject((_pass: ScenePass) => ({ current: null as WrittenScene | null }));

/** A live getter can request a block before the renderer finishes packing it. @perFrame */
function isPacked(block: PassBlock): block is SharedBlock {
  return block.snapshot !== undefined;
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
  write(spatial: TranspiledSpatial, pass: WrittenScene): void {
    this.count++;
    this.resume(spatial, pass);
  }

  /** A nested draw can have replaced the material's plain uniforms and samplers. @perFrame */
  resume(spatial: TranspiledSpatial, pass: WrittenScene, interrupted = false): void {
    const { stamp } = pass;
    const material = drawsOf(spatial.drawHooks).now();
    const link = material.passes(pass.slot);
    const needsBinding =
      interrupted || material.current !== link || link.stamp !== stamp || changed(link, spatial);
    // A live texture can draw the same material before this binding is complete.
    material.current = null;
    if (needsBinding) material.textures.begin();
    else material.textures.restore();
    const targets = interrupted ? resumedTargets(spatial, link) : undefined;
    this.writeBindings(spatial, pass, link, needsBinding ? material.textures : null, targets);
    if (needsBinding) material.textures.releaseUnused();
    material.current = link;
    link.stamp = stamp;
  }

  /** A later declaration needs the same scene without starting a new draw. @perFrame */
  writeBindings(
    spatial: TranspiledSpatial,
    pass: WrittenScene,
    link: PassLink,
    textures: PassTextures | null,
    targets?: SceneTargets
  ): void {
    const { stamp, scene } = pass;
    // A live getter can add declarations or throw. Record only the set that finished binding.
    const uniforms = spatial.uniforms.size;
    const samplers = spatial.textures.size;
    const blocks = spatial.blocks.size;
    let writers = this.written !== stamp ? this.writers : null;
    if (!writers && this.addedWriters.size) writers = this.addedWriters;
    if ((textures || targets) && this.blocks.size < spatial.bindings.passBlocks.length)
      writers = this.addBlocks(spatial, writers);
    spatial.bindings.write(spatial, scene, writers, textures?.bind ?? null, pass, targets);
    if (writers) {
      // Tables share scratch. Pack before another view can overwrite it.
      this.blocks.forEach(this.written === stamp ? packAdded : pack, pass.work);
      this.written = stamp;
      if (this.addedWriters.size) {
        this.addedWriters.clear();
        // A getter can retain an array before its new block has finished packing.
        if (spatial.drawHooks.currentBlocks() === this) spatial.drawHooks.useBlocks(this);
      }
    }
    link.uniforms = uniforms;
    link.textures = samplers;
    link.blocks = blocks;
  }

  /** @perFrame */
  block(name: string): SharedBlock | undefined {
    const block = this.blocks.get(name);
    return block && isPacked(block) ? block : undefined;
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
    this.blocks.set(name, { layout: shared, draws: this });
    for (const [key, writer] of shared.writers) {
      this.writers.set(key, writer);
      if (writers !== this.writers) writers.set(key, writer);
    }
  }
}

/** @perFrame */
function pack(this: SceneWork, block: PassBlock): void {
  block.snapshot = block.layout.packPass(block.snapshot);
  this.packedBlocks++;
}

/** @perFrame */
function packAdded(this: SceneWork, block: PassBlock): void {
  if (!isPacked(block)) pack.call(this, block);
}

// Templates with different layouts or light lists need separate copies of the same named block.
const layoutsOf = perObject((_slot: object) => perObject((_template: SceneBindings) => new PassBlocks()));

class MaterialDraw {
  readonly passes = perObject((_slot: object): PassLink => ({
    stamp: null,
    uniforms: 0,
    blocks: 0,
    textures: 0,
  }));
  current: PassLink | null = null;
  textures = new PassTextures();
  private spare?: PassTextures;

  /** A host can catch a failed texture read and still upload the outer draw. @perFrame */
  reconnect(
    blocks: PassBlocks,
    spatial: TranspiledSpatial,
    record: WrittenScene,
    link: PassLink,
    interrupted: boolean
  ): void {
    const { current, textures } = this;
    this.spare ??= new PassTextures();
    this.textures = this.spare;
    try {
      if (interrupted || link !== current) blocks.resume(spatial, record, interrupted);
      else {
        const targets = newTargets(spatial, link);
        this.current = null;
        this.textures.continueFrom(textures);
        blocks.writeBindings(spatial, record, link, targets.textures.size ? this.textures : null, targets);
        this.textures.releaseUnused();
        this.current = link;
      }
    } catch (error) {
      this.textures.clear();
      this.textures = textures;
      this.current = current;
      // A host can catch the error and draw with the rows it bound before the interruption.
      if (interrupted) record.elements?.rows.show(spatial.buffers);
      throw error;
    }
    textures.clear();
    this.spare = textures;
  }
}

const drawsOf = perObject((_hooks: DrawHooks) => new StatePerRender(() => new MaterialDraw()));

/** @perFrame */
function changed(link: PassLink, spatial: TranspiledSpatial): boolean {
  return (
    link.uniforms !== spatial.uniforms.size ||
    link.blocks !== spatial.blocks.size ||
    link.textures !== spatial.textures.size
  );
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
function newTargets(
  spatial: TranspiledSpatial,
  link: PassLink,
  textures = added(spatial.textures, link.textures)
): SceneTargets {
  return {
    uniforms: added(spatial.uniforms, link.uniforms),
    textures,
    blocks: added(spatial.blocks, link.blocks),
  };
}

// The saved readers still point at the outer light rows, including any edits for this draw.
const retainedOf = perObject(({ textures }: TranspiledSpatial): SceneTargets => ({
  blocks: new Map(),
  textures,
  uniforms: new Map(),
}));

/** Refresh the samplers and any new declarations from the inner draw. @perFrame */
function resumedTargets(spatial: TranspiledSpatial, link: PassLink): SceneTargets {
  if (link.uniforms === spatial.uniforms.size && link.blocks === spatial.blocks.size)
    return retainedOf(spatial);
  return newTargets(spatial, link, spatial.textures);
}

/** @notPerFrame link the blocks before the host can take a reference to their members */
export function linkSpatialBlocks(uniforms: TemplateUniforms, spatial: TranspiledSpatial): void {
  const { bindings } = spatial;
  const { drawHooks } = uniforms;
  const draws = drawsOf(drawHooks);
  restoreAfterNestedDraw(spatial, draws);
  uniforms.linkBlocks(bindings.passBlocks, read);

  /** @perFrame */
  function readAfterInterrupt(frame: NodeFrame): PassBlocks | undefined {
    return read(frame, true);
  }

  // A nested draw can use the same material between the hook and the upload.
  function read(frame: NodeFrame, interrupted = false): PassBlocks | undefined {
    const material = draws.now();
    const pass = scenePassesOf(frame).current()?.active;
    if (!pass || (!interrupted && !material.current)) return;
    const record = recordOf(pass).current;
    if (!record) return;
    const link = material.current?.stamp === record.stamp ? material.current : material.passes(pass.slot);
    if (link.stamp !== record.stamp) return;
    const blocks = layoutsOf(pass.slot)(bindings);
    const needsResume = interrupted || link !== material.current;
    if (!needsResume && !changed(link, spatial)) return blocks;
    // An upload can read a texture outside a hook. Keep the draw in scope for its getter.
    if (!drawHooks.currentFrame()) return drawHooks.withFrame(frame, interrupted ? readAfterInterrupt : read);
    material.reconnect(blocks, spatial, record, link, interrupted);
    return blocks;
  }
}

/** The host can share scene inputs until the pass ends or it supplies a new record. @perFrame */
export function writeScenePass(spatial: TranspiledSpatial, scene: SpatialScene): void {
  // A second write in the same hook must not read the previous scene through a retained member.
  if (spatial.drawHooks.currentBlocks()) spatial.drawHooks.useBlocks(undefined);
  const pass = spatialPassOf(spatial.drawHooks.currentFrame(), spatial);
  if (!pass) {
    const material = drawsOf(spatial.drawHooks).now();
    material.current = null;
    material.textures.clear();
    spatial.bindings.write(spatial, scene);
    return;
  }
  const record = recordOf(pass);
  const isShared = scene.shareWithinPass === true;
  if (!isShared || !record.current?.isShared || record.current.scene !== scene)
    record.current = { slot: pass.slot, work: pass.work, scene, stamp: {}, isShared };
  const blocks = layoutsOf(pass.slot)(spatial.bindings);
  blocks.write(spatial, record.current);
  spatial.drawHooks.useBlocks(blocks);
}
