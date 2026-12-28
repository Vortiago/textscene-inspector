import * as THREE from 'three';
import { uniform } from 'three/tsl';
import type { Node, NodeFrame, UniformNode } from 'three/webgpu';
import {
  isArrayValue,
  isStructValue,
  uniformView,
  type ArrayValue,
  type StructValue,
  type Value,
} from '../language/emitValue.js';
import type { StructMember, StructOf } from '../language/shaderTree.js';
import { BindingTargets } from '../uniforms/bindingTable.js';
import type { ReaderArray } from './readerCopy.js';
import { initialValue, VECTORS } from './initialValue.js';
import { TemplateBlock, type BlockMemberWriter, type SharedBlocks } from './templateBlock.js';
import { CONSTRUCTORS } from '../language/emitConstant.js';
import { glslShapeOf } from './glslTypes.js';
import { Specialisation } from './specialisation.js';
import type { BlockMember, InterfaceBlockNode } from './templateTree.js';

/** A template uniform as a binding table writes it: a uniform node, an integer vector, or a block member. */
export type TemplateUniform = UniformNode<unknown> | IntegerVectorUniform | BlockMemberWriter;

/** Runs before each draw of a program, once the frame names the object drawn. */
export type DrawHook = (frame: NodeFrame) => void;

type BlocksOf = (frame: NodeFrame, resumed?: boolean) => SharedBlocks | undefined;

/** The hooks a program runs once before each draw, ahead of the upload of the blocks they write. */
export class DrawHooks {
  private readonly hooks: DrawHook[] = [];
  /** Each renderer has a frame of its own, whose `renderId` counts its draws apart from the others. */
  private ranFrame: NodeFrame | null = null;
  private ranFor = Number.NaN;

  private drawing: NodeFrame | null = null;
  blocksOf?: BlocksOf;
  beforeNested?: DrawHook;
  private active?: SharedBlocks;
  private retained?: ReaderArray[];

  /** The frame whose hook is running. A host may also write uniforms outside a draw. */
  currentFrame(): NodeFrame | null {
    return this.drawing;
  }

  add(hook: DrawHook): void {
    this.hooks.push(hook);
  }

  /** Runs each hook, once for the draw `frame.renderId` counts. */
  run(frame: NodeFrame): void {
    if (frame === this.ranFrame && frame.renderId === this.ranFor) return;
    if (this.drawing && this.active) this.beforeNested?.(frame);
    this.ranFrame = frame;
    this.ranFor = frame.renderId;
    this.withFrame(frame, this.callHooks);
  }

  private readonly callHooks = (frame: NodeFrame): void => {
    for (let index = 0; index < this.hooks.length; index++) this.hooks[index]!(frame);
  };

  /** @notPerFrame the first time a host asks for a shared array */
  retainArray(array: ReaderArray): void {
    (this.retained ??= []).push(array);
    array.refresh();
  }

  /** The rest of the outer blocks must not run the same hooks again. @perFrame */
  resume(): void {
    if (!this.drawing) return;
    this.ranFrame = this.drawing;
    this.ranFor = this.drawing.renderId;
    this.blocksOf?.(this.drawing, true);
  }

  /** Specialisation can add uniforms after the host has supplied the scene. @perFrame */
  refreshBlocks(): void {
    const frame = this.drawing ?? this.ranFrame;
    if (frame) this.blocksOf?.(frame);
  }

  currentBlocks(): SharedBlocks | undefined {
    return this.active;
  }

  /** @perFrame */
  useBlocks(blocks: SharedBlocks | undefined): void {
    this.active = blocks;
    if (!this.retained) return;
    for (let i = 0; i < this.retained.length; i++) this.retained[i]!.refresh();
  }

  /** A nested reader can take its first array while both views use the same frame. @perFrame */
  withFrame<T>(frame: NodeFrame, read: (frame: NodeFrame) => T, blocks?: SharedBlocks): T {
    const outer = this.drawing;
    const previous = this.active;
    this.drawing = frame;
    try {
      this.useBlocks(blocks);
      return read(frame);
    } finally {
      this.drawing = outer;
      this.useBlocks(previous);
    }
  }
}

/** The stages of one program share them, so a block both stages declare is one set. */
export class TemplateUniforms {
  /** Written only by `held` and `uniformOf`, at a member's first declaration. */
  readonly byName: Map<string, TemplateUniform> = new BindingTargets<TemplateUniform>();

  /** Written only by `held`: each block by instance name, which both stages share. */
  readonly blocks = new Map<string, TemplateBlock>();

  /** Written only by `specialisation`: the program's specialisation constants, which its materials key on. */
  readonly specialisations = new Map<string, Specialisation>();

  private passes?: { excluded: ReadonlySet<string>; constants: Map<string, Specialisation> }[];

  /** Written only by `presetSpecialisation`: the values a first emit folds in place of the declared ones. */
  private readonly presets = new Map<string, number | boolean>();

  /** Each block's node runs them at its update, so they run whichever block a draw reads. */
  readonly drawHooks = new DrawHooks();

  private shared?: readonly string[];

  /** @notPerFrame link the blocks of a new program and those a later stage declares */
  linkBlocks(names: readonly string[], blocksOf: BlocksOf): void {
    this.shared = names;
    this.drawHooks.blocksOf = blocksOf;
    for (const name of names) this.blocks.get(name)?.shareEachDraw(name);
  }

  /** `specialisedMembers` names each block member that folds as a specialisation constant (ADR-0088). */
  constructor(private readonly specialisedMembers: ReadonlySet<string> = new Set()) {}

  /** A block's struct of members, named by its instance, or by the block name when it has none. */
  block(block: InterfaceBlockNode, structOf: StructOf): StructValue {
    const name = block.instanceName ?? block.blockName;
    const members = block.members.filter((member): member is BlockMember => member.kind !== 'slot');
    const held = this.held(name, name, members, structOf);
    return this.withSpecialisations(name, members, [...held.value.members.values()], structOf);
  }

  /** `values` by the names of `members`, a member `specialisedMembers` names folded as a constant. */
  private withSpecialisations(
    path: string,
    members: readonly StructMember[],
    values: readonly Value[],
    structOf: StructOf
  ): StructValue {
    const memberValue = (member: StructMember, index: number): Value => {
      const name = `${path}.${member.name}`;
      if (this.specialisedMembers.has(name))
        return member.arraySize === undefined
          ? this.specialisation(name, member.type, initialValue(member.type) as number | boolean)
          : this.specialisedArray(name, member.type, values[index] as ArrayValue);
      const struct = member.arraySize === undefined ? structOf(member.type) : undefined;
      if (!struct) return values[index]!;
      const fields = [...(values[index] as StructValue).members.values()];
      return this.withSpecialisations(name, struct.members, fields, structOf);
    };
    return uniformView({
      kind: 'struct',
      members: new Map(members.map((member, index) => [member.name, memberValue(member, index)])),
    });
  }

  /** The block `name` of `members`, the one a first declaration made for a second stage's. */
  private held(
    name: string,
    prefix: string,
    members: readonly StructMember[],
    structOf: StructOf
  ): TemplateBlock {
    const known = this.blocks.get(name);
    if (known) {
      this.alias(name, prefix, known.members, members);
      return known;
    }
    const block = new TemplateBlock(prefix, members, structOf, this.drawHooks);
    if (this.shared?.includes(name)) block.shareEachDraw(name);
    block.node.beforeDraw = (frame) => this.drawHooks.run(frame);
    // A specialised array keeps its writer: an element left unpreset reads the uniform.
    for (const [member, writer] of block.writers)
      if (!this.specialisedMembers.has(member) || 'array' in writer) this.byName.set(member, writer);
    this.blocks.set(name, block);
    return block;
  }

  /** Names each member of a second declaration as the first: Godot's stages name one push constant apart. */
  private alias(
    name: string,
    prefix: string,
    known: readonly StructMember[],
    members: readonly StructMember[]
  ): void {
    const isSameLayout =
      known.length === members.length && known.every((member, index) => sameType(member, members[index]!));
    if (!isSameLayout)
      throw new Error(`expected each stage to declare the block ${name} with the same member types`);
    members.forEach((member, index) => {
      const knownName = `${prefix}.${known[index]!.name}`;
      const ownName = `${prefix}.${member.name}`;
      if (knownName === ownName) return;
      // eslint-disable-next-line work/nested-loop-spends-work -- only a second stage renames a block, and Godot's templates alone have one.
      for (const [writerName, writer] of [...this.byName])
        if (writerName === knownName || writerName.startsWith(`${knownName}.`))
          this.byName.set(ownName + writerName.slice(knownName.length), writer);
    });
  }

  // A pass built on its first draw can declare constants the colour variant never sees.
  specialisationsExcept(excluded: ReadonlySet<string>): ReadonlyMap<string, Specialisation> {
    const constants = new Map(this.specialisations);
    for (const name of excluded) constants.delete(name);
    (this.passes ??= []).push({ excluded, constants });
    return constants;
  }

  /** The literal of the specialisation constant `name`, at its declared value until a binding writes it. */
  specialisation(name: string, type: string, declared: number | boolean): Node {
    let constant = this.specialisations.get(name);
    if (!constant) {
      constant = new Specialisation(type, this.presets.get(name) ?? declared);
      this.specialisations.set(name, constant);
      if (this.passes) {
        for (const pass of this.passes) if (!pass.excluded.has(name)) pass.constants.set(name, constant);
      }
    }
    return constant.literal();
  }

  /** An array member: each preset `name[index]` folds to a literal, the rest read `uniform`. */
  private specialisedArray(name: string, type: string, uniform: ArrayValue): ArrayValue {
    const declared = initialValue(type) as number | boolean;
    return {
      kind: 'array',
      count: uniform.count,
      element: (index) => {
        if (typeof index !== 'number')
          throw new Error(`expected a constant index into the specialised array ${name}, got an expression`);
        const element = `${name}[${index}]`;
        return this.presets.has(element)
          ? this.specialisation(element, type, declared)
          : uniform.element(index);
      },
    };
  }

  presetSpecialisation(name: string, value: number | boolean): void {
    this.presets.set(name, value);
  }

  /** A uniform of the default block, `uniform uint omni_light_indices[8];`: an array is its own block. */
  plain(name: string, type: string, arraySize?: number): Value {
    if (!arraySize) return this.uniformOf(name, type);
    const block = this.held(`${name}[]`, '', [{ name, type, arraySize }], () => undefined);
    return block.value.members.get(name)!;
  }

  /** The node that reads the block member `name`, or nothing when no block holds it. */
  private memberRead(name: string): Node | undefined {
    for (const block of this.blocks.values()) {
      if (block.prefix && !name.startsWith(`${block.prefix}.`)) continue;
      const path = block.prefix ? name.slice(block.prefix.length + 1) : name;
      let value: Value | undefined = block.value;
      for (const part of path.split('.'))
        value = value && isStructValue(value) ? value.members.get(part) : undefined;
      if (value && !isStructValue(value) && !isArrayValue(value)) return value;
    }
    return undefined;
  }

  /** The uniform `name` of `type`, which a block member of that name shares once a stage declares it. */
  uniformOf(name: string, type: string): Node {
    const held = this.byName.get(name);
    if (held instanceof IntegerVectorUniform) return held.node;
    if (held) return this.memberRead(name) ?? (held as unknown as Node);
    const lanes = integerVectorLanes(type);
    if (lanes) {
      const vector = new IntegerVectorUniform(type, lanes);
      this.byName.set(name, vector);
      return vector.node;
    }
    const node = (uniform as unknown as (value: unknown, type: string) => Node)(initialValue(type), type);
    this.byName.set(name, node as unknown as UniformNode<unknown>);
    return node;
  }
}

interface IntegerLanes {
  readonly scalar: 'int' | 'uint';
  readonly count: number;
}

/** The scalar and lane count of an `ivec` or `uvec`, or null for any other type. */
function integerVectorLanes(type: string): IntegerLanes | null {
  const shape = glslShapeOf(type);
  if (!shape || shape.columns !== 1 || shape.rows === 1) return null;
  if (shape.scalar !== 'int' && shape.scalar !== 'uint') return null;
  return { scalar: shape.scalar, count: shape.rows };
}

/** A scalar uniform per lane: three uploads vector lanes as floats (`WebGLUniformsGroups.js:307`). */
class IntegerVectorUniform {
  readonly node: Node;
  private readonly lanes: UniformNode<number>[];

  constructor(type: string, { scalar, count }: IntegerLanes) {
    this.lanes = Array.from({ length: count }, () =>
      (uniform as unknown as (value: number, type: string) => UniformNode<number>)(0, scalar)
    );
    this.node = CONSTRUCTORS[type]!(...(this.lanes as unknown as Node[]));
  }

  get value(): THREE.Vector2 | THREE.Vector3 | THREE.Vector4 {
    const vector = VECTORS[this.lanes.length]!() as THREE.Vector4;
    return vector.fromArray(this.lanes.map((lane) => lane.value as number));
  }

  // Indexed, not `toArray`: `writeBindings` sets it before each draw.
  set value(vector: { getComponent(index: number): number }) {
    for (let index = 0; index < this.lanes.length; index++)
      this.lanes[index]!.value = vector.getComponent(index);
  }
}

const sameType = (a: StructMember, b: StructMember) => a.type === b.type && a.arraySize === b.arraySize;
