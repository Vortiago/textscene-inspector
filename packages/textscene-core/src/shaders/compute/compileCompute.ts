import { CompileWorkError, spendLinesOf, withCompileWork } from '../language/compileWork.js';
import { ShadingLanguageError, type SourcePosition } from '../language/shadingLanguageError.js';
import { parseTemplateStage } from '../template/parseTemplate.js';
import { preprocess } from '../template/preprocess.js';
import type { StageLine } from '../template/stages.js';
import {
  checkSourcePath,
  checkStageCharacters,
  computeStageLines,
  type ComputeSource,
} from './computeFile.js';
import { computeProgram, type ComputeProgram } from './computeProgram.js';
import { ComputeRefusal, type ComputeRefusalKind } from './computeRefusal.js';
import { CompiledProgram } from './cpu/compiledProgram.js';
import type { SpecialisableProgram } from './cpu/specialisedStage.js';

/** Why a compute file or stage does not compile, at a place in the file and in the stage glslang reads. */
export interface ComputeDiagnostic {
  readonly kind: ComputeRefusalKind;
  readonly message: string;
  readonly position: SourcePosition;
  /** The 1-based line of the stage text, as glslang's messages count it. */
  readonly stageLine?: number;
}

/** A compiled program, or why there is none. */
export type ComputeCompilation =
  | { readonly program: ComputeProgram; readonly refusal?: undefined }
  | { readonly refusal: ComputeDiagnostic; readonly program?: undefined };

/** A raw compute stage, as `RDShaderSource.source_compute` takes it: GLSL with no file sections. */
export interface ComputeStageSource {
  readonly path: string;
  readonly text: string;
}

/** A user's `.glsl` compute file, read under Godot's file rules, then its stage compiled. */
export function compileCompute(source: ComputeSource): ComputeCompilation {
  return withCompileWork(() => {
    let lines: StageLine[];
    try {
      spendLines(source);
      lines = computeStageLines(source);
    } catch (error) {
      return { refusal: diagnosticOf(error, []) };
    }
    return compiledStage(source.path, lines);
  });
}

/** A raw compute stage, with no file sections, includes or versions. */
export function compileComputeStage(source: ComputeStageSource): ComputeCompilation {
  return withCompileWork(() => {
    try {
      checkSourcePath(source.path, { file: '', line: 1, column: 1 });
      checkStageCharacters(source.text.length, 'this stage', { file: source.path, line: 1, column: 1 });
      spendLines(source);
    } catch (error) {
      return { refusal: diagnosticOf(error, []) };
    }
    const lines = source.text
      .split('\n')
      .map((text, index) => ({ text, file: source.path, line: index + 1 }));
    return compiledStage(source.path, lines);
  });
}

const spendLines = (source: ComputeStageSource) =>
  spendLinesOf(source.text, { file: source.path, line: 1, column: 1 });

function compiledStage(path: string, lines: readonly StageLine[]): ComputeCompilation {
  return withCompileWork(() => compiledWithin(path, lines));
}

function compiledWithin(path: string, lines: readonly StageLine[]): ComputeCompilation {
  try {
    const preprocessed = preprocess(lines);
    const program: SpecialisableProgram = {
      ...computeProgram(path, parseTemplateStage('compute', preprocessed)),
      preprocessed,
    };
    // A first compilation finds what the CPU dispatch does not run, before a caller binds anything.
    new CompiledProgram(program, new Map());
    return { program };
  } catch (error) {
    return { refusal: diagnosticOf(error, lines) };
  }
}

/** The stage line of a file position: the first stage line read from that file and line. */
function stageLineOf(position: SourcePosition, lines: readonly StageLine[]): number | undefined {
  const index = lines.findIndex((line) => line.file === position.file && line.line === position.line);
  return index === -1 ? undefined : index + 1;
}

function diagnosticOf(error: unknown, lines: readonly StageLine[]): ComputeDiagnostic {
  if (error instanceof ComputeRefusal || error instanceof ShadingLanguageError) {
    const kind =
      error instanceof ComputeRefusal
        ? error.kind
        : error instanceof CompileWorkError
          ? 'unsupported'
          : 'compile error';
    const stageLine = stageLineOf(error.position, lines);
    return { kind, message: error.reason, position: error.position, ...(stageLine ? { stageLine } : {}) };
  }
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return { kind: 'internal fault', message, position: { file: lines[0]?.file ?? '', line: 1, column: 1 } };
}
