import type { Value } from '../language/emitValue.js';
import { withGlslTypes } from '../language/glslTypes.js';
import { GODOT_SCENE_SHADING, type SceneShading } from '../../godot/rendering/sceneShading.js';
import { GODOT_VERSION } from '../language/instructionTable.generated.js';
import type { ParsedShader } from '../language/parseShader.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { checkTranspiled, type BoundInputs } from '../language/transpiledRows.js';
import { GODOT_SAMPLING, type ProjectSampling } from '../uniforms/samplerState.js';
import { bindParameters, type TranspiledUniform } from '../uniforms/transpiledUniform.js';
import type { BuffersApart } from './templateBuffers.js';
import { programResources, type ProgramResources } from './emitTemplate.js';
import { generalDefinesOf } from './generalDefines.js';
import { godotId } from './godotIds.js';
import {
  compileMaterial,
  isCompatibilityTemplate,
  linkTemplateStage,
  type CompiledMaterial,
} from './link.js';
import type { ModeTable } from './modeTable.js';
import { MODE_TABLES } from './modeTables.generated.js';
import type { StageName } from './stages.js';
import type { TemplateStageNode } from './templateTree.js';
import { TRANSPILER_VERSION, type TreeMemo } from './treeMemo.js';
import type { GlobalParameters } from '../uniforms/globalParameters.js';

/** The template variant a shader type draws with, and the memo that holds its linked stages. */
export interface ProgramTemplate {
  readonly shaderType: string;
  readonly template: string;
  readonly defines: string;
  readonly memo: TreeMemo;
  /** The block members the previewer holds for a whole frame, each folded as a specialisation constant. */
  readonly specialisedMembers?: ReadonlySet<string>;
  /** The buffers held apart from the program's own row texture. */
  readonly buffersApart?: BuffersApart;
}

/** A user's shader linked into its template, before either stage is emitted. */
export interface LinkedProgram {
  /** The template stage with the material's code linked in, under `defines` or the template's own. */
  readonly linked: (stage: StageName, defines?: string) => TemplateStageNode;
  /** The uniforms, textures, buffers and varyings that both stages share. */
  readonly resources: ProgramResources;
  /** Each uniform of the material by name, which takes `set_shader_parameter`'s value. */
  readonly parameters: ReadonlyMap<string, TranspiledUniform>;
  /** The node of each material uniform, by the name it has in the linked stages. */
  readonly parameterValues: ReadonlyArray<readonly [string, Value]>;
}

/** The actions of the compiler that builds `program`'s template: a Compatibility one has its own. */
function modeTableOf({ shaderType, template }: ProgramTemplate, shading: SceneShading): ModeTable {
  const table = MODE_TABLES[isCompatibilityTemplate(template) ? `gles3/${shaderType}` : shaderType]!;
  if (!shading.isVertexShadingForced) return table;
  // The general defines hold it already (scene_shader_forward_clustered.cpp:880-883).
  const modeDefines = Object.entries(table.render_mode_defines).filter(
    ([mode]) => mode !== 'vertex_lighting'
  );
  return { ...table, render_mode_defines: Object.fromEntries(modeDefines) };
}

/** How a material's uniforms take their values, and the project settings its template builds with. */
export interface ParameterOptions extends BoundInputs {
  /** The project's texture filter settings, Godot's defaults when left out. */
  readonly sampling?: ProjectSampling;
  /** Whether a source colour converts to linear, true when left out. */
  readonly usesLinearColors?: boolean;
  /** The project's scene shading settings, Godot's defaults when left out. */
  readonly sceneShading?: SceneShading;
  /** The global parameters a `global uniform` reads, the default buffer's when left out. */
  readonly globals?: GlobalParameters;
}

/** Each stage of `program` with the shader linked in, whose uniforms the caller binds apart. */
export function linkedStages(
  { code, tree }: ParsedShader,
  file: string,
  program: ProgramTemplate,
  {
    boundBuffers,
    sceneShading = GODOT_SCENE_SHADING,
  }: Pick<ParameterOptions, 'boundBuffers' | 'sceneShading'> = {}
): LinkedProgram['linked'] {
  if (tree.shaderType !== program.shaderType)
    throw new ShadingLanguageError(
      `expected a shader of 'shader_type ${program.shaderType}', found ${tree.shaderType ?? 'none'}`,
      tree.headPosition ?? { file, line: 1, column: 1 }
    );
  checkTranspiled(tree, { boundBuffers });
  let material: CompiledMaterial | undefined;
  const general = generalDefinesOf(program.template, sceneShading);
  return (stage, defines = program.defines) =>
    program.memo.tree(
      {
        source: code,
        file,
        shaderType: program.shaderType,
        template: program.template,
        stage,
        general,
        defines,
        godotVersion: GODOT_VERSION,
        transpilerVersion: TRANSPILER_VERSION,
      },
      () => {
        material ??= compileMaterial(withGlslTypes(tree), modeTableOf(program, sceneShading));
        return linkTemplateStage(program.template, stage, defines, material, general);
      }
    );
}

/**
 * Links a parsed shader from `file` into `program`'s template.
 * @canonical link a user's shader into a Godot template
 */
export function linkedProgram(
  parsed: ParsedShader,
  file: string,
  program: ProgramTemplate,
  { sampling = GODOT_SAMPLING, usesLinearColors = true, globals, ...stageOptions }: ParameterOptions = {}
): LinkedProgram {
  const linked = linkedStages(parsed, file, program, stageOptions);
  const { tree } = parsed;
  // Sky and spatial targets are linear: `sky.cpp:193`, `scene_shader_forward_clustered.cpp:595`.
  const parameters = bindParameters(tree, { usesLinearColors, sampling, ...(globals && { globals }) });
  const parameterValues = [...parameters].flatMap(([name, { value }]) =>
    value ? [[godotId(name), value] as const] : []
  );
  return {
    linked,
    resources: programResources({
      specialisedMembers: program.specialisedMembers,
      buffersApart: program.buffersApart,
    }),
    parameters,
    parameterValues,
  };
}
