import type { SourcePosition } from '../../language/shadingLanguageError.js';
import type { ComputeProgram } from '../computeProgram.js';
import { StepLimitError } from '../cpu/frame.js';
import type { GroupRange } from '../cpu/runDispatch.js';
import { ComputeDispatchError } from '../checkDispatch.js';
import type { GroupsResult } from '../dispatchCompute.js';
import type { ComputeDispatch } from '../dispatchTypes.js';

/** A worker keeps each program it is sent under its id, so a dispatch sends only what changes. */
export type ComputeRequest =
  | { readonly kind: 'program'; readonly id: number; readonly program: ComputeProgram }
  | { readonly kind: 'forget'; readonly id: number }
  | {
      readonly kind: 'dispatch';
      readonly job: number;
      readonly program: number;
      readonly dispatch: ComputeDispatch;
      readonly range: GroupRange;
      readonly recordsWrites: boolean;
    };

/** An error as it crosses to the page: what it takes to raise the same error there. */
export interface SentError {
  readonly name: string;
  readonly message: string;
  readonly problems?: readonly string[];
  readonly limit?: number;
  readonly position?: SourcePosition;
}

export type ComputeReply =
  | { readonly job: number; readonly ok: true; readonly output: GroupsResult }
  | { readonly job: number; readonly ok: false; readonly error: SentError };

export function sentError(error: unknown): SentError {
  if (error instanceof StepLimitError)
    return { name: error.name, message: error.message, limit: error.limit, position: error.position };
  if (error instanceof ComputeDispatchError)
    return { name: error.name, message: error.message, problems: error.problems };
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { name: 'Error', message: String(error) };
}

/** The error a worker sent, as the class it was thrown as where that class crosses. */
export function receivedError(sent: SentError): Error {
  if (sent.name === 'StepLimitError') return new StepLimitError(sent.limit!, sent.position!);
  if (sent.name === 'ComputeDispatchError') return new ComputeDispatchError(sent.problems!);
  const error = new Error(sent.message);
  error.name = sent.name;
  return error;
}

/** The buffers a reply hands over instead of copying. */
export function repliedBuffers(output: GroupsResult): ArrayBuffer[] {
  const bytes = output.bindings.flatMap(
    (binding) => binding.buffer ?? binding.image?.bytes ?? binding.images?.map((image) => image.bytes) ?? []
  );
  return [...new Set([...bytes, ...(output.writes?.flat().filter((mask) => mask !== undefined) ?? [])])];
}
