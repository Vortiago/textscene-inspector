import { glslBlock } from '../language/godotText.js';
import { INSTRUCTION_TABLE } from '../language/instructionTable.generated.js';
import type {
  BlockNode,
  FunctionNode,
  ShaderNode,
  StructNode,
  UniformNode,
  VaryingNode,
} from '../language/shaderTree.js';
import { isSamplerType, shapeOf } from '../language/types.js';
import { builtInsNamed, withConstantsFirst } from '../language/treeWalk.js';
import { generalDefinesOf } from './generalDefines.js';
import { globalUniformText, instanceUniformText } from './globalUniformText.js';
import { godotId, GodotIds } from './godotIds.js';
import type { ModeTable } from './modeTable.js';
import { RecentSyntax } from '../recentSyntax.js';
import { parseTemplateStage } from './parseTemplate.js';
import { preprocess, type Preprocessed } from './preprocess.js';
import { splitStages, type StageName } from './stages.js';
import { templateText } from './templateText.js';
import type { GlobalNode, TemplateStageNode } from './templateTree.js';
import { compatibilityVariantLines, variantLines, type VariantDefines, type VariantLine } from './variant.js';

/** What a material gives each variant of a template: Godot's `GeneratedCode` and its defines. */
export interface CompiledMaterial {
  /** The body of each stage function, by its code section, `SKY`, with Godot's ids. */
  readonly code: ReadonlyMap<string, BlockNode>;
  /** The structs and the other functions, which the `#GLOBALS` slot takes. */
  readonly globals: readonly (StructNode | FunctionNode)[];
  /** The varyings each stage's `#GLOBALS` slot declares first (`shader_compiler.cpp:688-737`). */
  readonly varyings: Readonly<Record<'vertex' | 'fragment', readonly GlobalNode[]>>;
  /** The defines of the material's render modes, then of the built-ins it reads: `custom_defines`. */
  readonly custom: readonly string[];
  /** Whether a uniform takes a member of the `MaterialUniforms` block (`shader_compiler.cpp:566-622`). */
  readonly hasUniforms: boolean;
  /** The GLSL text of each built-in. */
  readonly renames: Readonly<Record<string, string>>;
  /** The GLSL text of each uniform read from the global buffer, by its Godot id. */
  readonly bufferUniformTexts: ReadonlyMap<string, string>;
  /** The Godot id of each `global` uniform the buffer reads, whose member holds its first slot. */
  readonly globalIndices: readonly string[];
  /** The sampler of each built-in texture. */
  readonly customSamplers: Readonly<Record<string, string>>;
}

/** The material's tree as Godot's compiler hands it to `ShaderRD`. */
export function compileMaterial(shader: ShaderNode, table: ModeTable): CompiledMaterial {
  const ids = new GodotIds(shader.structs);
  const stages = stageFunctionsOf(shader.shaderType ?? '');
  const code = new Map<string, BlockNode>();
  const functions: FunctionNode[] = [];
  for (const parsed of shader.functions) {
    // GLSL reads the material as the text Godot writes for it, so its tree is the one GLSL reads.
    const definition = { ...parsed, body: glslBlock(withConstantsFirst(shader, parsed)) };
    if (stages.has(definition.rname)) code.set(definition.rname.toUpperCase(), ids.block(definition.body));
    else functions.push(ids.function(definition));
  }
  return {
    code,
    globals: [...shader.structs.map((struct) => ids.struct(struct)), ...functions],
    varyings: varyingGlobals(shader.varyings),
    custom: [...renderModeDefines(shader, table), ...usageDefines(shader, table)],
    hasUniforms: shader.uniforms.some(isBlockMember),
    renames: table.renames,
    bufferUniformTexts: new Map([
      ...shader.uniforms
        .filter(({ scope }) => scope === 'instance')
        .map((uniform) => [godotId(uniform.name), instanceUniformText(uniform, table)] as const),
      ...shader.uniforms
        .filter(isBufferGlobal)
        .map((uniform) => [godotId(uniform.name), globalUniformText(uniform, table)] as const),
    ]),
    globalIndices: shader.uniforms.filter(isBufferGlobal).map((uniform) => godotId(uniform.name)),
    customSamplers: table.custom_samplers,
  };
}

/** A `global` uniform that is no sampler reads the buffer (`shader_compiler.cpp:587`). */
const isBufferGlobal = (uniform: UniformNode) => uniform.scope === 'global' && !isSamplerType(uniform.type);

/** An instance uniform and a sampler take no member of the block: Godot binds them apart. */
const isBlockMember = (uniform: UniformNode) => uniform.scope !== 'instance' && !isSamplerType(uniform.type);

/** Each varying as an `out` and an `in`, or a fragment global when `fragment()` writes it. */
function varyingGlobals(varyings: readonly VaryingNode[]): CompiledMaterial['varyings'] {
  const vertex: GlobalNode[] = [];
  const fragment: GlobalNode[] = [];
  for (const varying of varyings) {
    const declared = (words: string[]): GlobalNode => ({
      kind: 'global',
      qualifiers: { layout: [], words },
      type: varying.type,
      declarators: [
        {
          name: godotId(varying.name),
          ...(varying.arraySize ? { arraySize: varying.arraySize } : {}),
          position: varying.position,
        },
      ],
      position: varying.position,
    });
    if (varying.stage === 'fragment') {
      fragment.push(declared([]));
      continue;
    }
    // A boolean varying never assigned has no GLSL declaration (`shader_compiler.cpp:697`).
    if (shapeOf(varying.type)?.scalar === 'bool') continue;
    const interpolation = varying.interpolation === 'flat' ? ['flat'] : [];
    vertex.push(declared([...interpolation, 'out']));
    fragment.push(declared([...interpolation, 'in']));
  }
  return { vertex, fragment };
}

/** One stage of a template variant, with `material` in its slots, under the class's `general` defines. */
export function linkTemplateStage(
  file: string,
  stage: StageName,
  variant: string,
  material: CompiledMaterial,
  general = generalDefinesOf(file)
): TemplateStageNode {
  const defines = variantDefines(variant, general, material);
  const preprocessed = expandedTemplate(file, stage, defines);
  return parseTemplateStage(stage, preprocessed, material);
}

interface Expansion {
  readonly file: string;
  readonly stage: StageName;
  readonly defines: VariantDefines;
  readonly text: Preprocessed;
}

/** Written only by expandedTemplate. Drop the least recent past three vertex and fragment pairs. */
const expansions = new RecentSyntax<Expansion>(6);

function expandedTemplate(file: string, stage: StageName, defines: VariantDefines): Preprocessed {
  const expansion = expansions.read(
    (entry) => entry.file === file && entry.stage === stage && sameDefines(entry.defines, defines),
    () => ({
      file,
      stage,
      defines: { ...defines, custom: [...defines.custom] },
      text: preprocess(linesOf(file, stage, defines)),
    })
  );
  return expansion.text;
}

function sameDefines(a: VariantDefines, b: VariantDefines): boolean {
  return (
    a.general === b.general &&
    a.variant === b.variant &&
    a.hasUniforms === b.hasUniforms &&
    sameStrings(a.custom, b.custom) &&
    sameStrings(a.codeSections, b.codeSections)
  );
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((text, index) => text === b[index]);
}

/** A template's own stages hold no material, so no slot takes code. */
const NO_MATERIAL = { custom: [], hasUniforms: false, code: new Map() };

/** One stage of a template that takes no material, under the variant `defines`, as `ShaderRD` builds it. */
export function ownTemplateStage(file: string, stage: StageName, defines: string): TemplateStageNode {
  return parseTemplateStage(stage, preprocess(templateVariant(file, stage, defines, NO_MATERIAL)));
}

/** The lines of one stage of a template variant, with the defines and the code sections of `material`. */
export function templateVariant(
  file: string,
  stage: StageName,
  variant: string,
  material: Pick<CompiledMaterial, 'custom' | 'hasUniforms' | 'code'>,
  general = generalDefinesOf(file)
): VariantLine[] {
  return linesOf(file, stage, variantDefines(variant, general, material));
}

function variantDefines(
  variant: string,
  general: string,
  material: Pick<CompiledMaterial, 'custom' | 'hasUniforms' | 'code'>
): VariantDefines {
  return {
    general,
    variant,
    custom: material.custom,
    hasUniforms: material.hasUniforms,
    codeSections: [...material.code.keys()],
  };
}

function linesOf(file: string, stage: StageName, defines: VariantDefines): VariantLine[] {
  const lines = splitStages(file, templateText)[stage];
  if (!lines) throw new Error(`expected a ${stage} stage in ${file}, found none`);
  return isCompatibilityTemplate(file)
    ? compatibilityVariantLines(lines, defines)
    : variantLines(lines, defines);
}

/** A template of Godot's Compatibility renderer, which `ShaderGLES3` builds. */
export const isCompatibilityTemplate = (file: string) => file.startsWith('gles3/');

/** The stage functions of a shader type, `sky`: each scope of its built-ins but the shared ones. */
function stageFunctionsOf(shaderType: string): ReadonlySet<string> {
  const scopes = INSTRUCTION_TABLE.filter((row) => row.id.startsWith(`${shaderType}.`)).map(
    (row) => row.id.split('.')[1]!
  );
  return new Set(scopes.filter((scope) => scope !== 'global' && scope !== 'constants'));
}

/** The define of each render mode, once per mode, in the text's order (`shader_compiler.cpp:457-461`). */
function renderModeDefines(shader: ShaderNode, table: ModeTable): string[] {
  const modes = new Set(shader.renderModes.map((mode) => mode.name));
  return [...modes].flatMap((mode) => table.render_mode_defines[mode] ?? []);
}

/** Each usage define of the built-ins `shader` names, once, in the order of the text. */
function usageDefines(shader: ShaderNode, table: ModeTable): string[] {
  const defines = [...builtInsNamed(shader)].flatMap((name) => usageDefineOf(table, name) ?? []);
  return [...new Set(defines)];
}

/** The define a read of `name` adds, or nothing: `@NAME` reads NAME's (`shader_compiler.cpp:908-910`). */
export function usageDefineOf(table: ModeTable, name: string): string | undefined {
  const define = table.usage_defines[name];
  return define?.startsWith('@') ? table.usage_defines[define.slice(1)] : define;
}
