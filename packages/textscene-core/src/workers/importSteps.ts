import type { GeneratedLod, LodSourceSurface } from '../godot/import/generateLods';
import type { WorkerJobInput, WorkerJobName, WorkerJobOutput } from './jobs';

/** Import work that runs on the loading thread, traced as a job beside the worker jobs. */
interface ImportSteps {
  'mesh-lods': {
    input: { surface: LodSourceSurface; normalMergeAngle: number };
    output: GeneratedLod[];
  };
}

export type ImportStepName = keyof ImportSteps;
export type ImportStepInput<Name extends ImportStepName> = ImportSteps[Name]['input'];
export type ImportStepOutput<Name extends ImportStepName> = ImportSteps[Name]['output'];

/** A job a recording can trace: a worker job or an import step. */
export type TracedJobName = WorkerJobName | ImportStepName;
export type TracedJobInput<Name extends TracedJobName> = Name extends WorkerJobName
  ? WorkerJobInput<Name>
  : Name extends ImportStepName
    ? ImportStepInput<Name>
    : never;
export type TracedJobOutput<Name extends TracedJobName> = Name extends WorkerJobName
  ? WorkerJobOutput<Name>
  : Name extends ImportStepName
    ? ImportStepOutput<Name>
    : never;
