import type * as THREE from 'three';
import { ProfileHooks } from './profileHooks.js';

export interface ProgramBuild {
  readonly id: number;
  readonly name: string;
  /** CPU time inside compileShader for the vertex and fragment shaders. */
  readonly compileMs: number;
  readonly linkMs: number;
  /** CPU time in the first call that returns the link result, if one has run. */
  readonly firstQueryMs: number | null;
  /** Elapsed time to the first observed completion, including other work while a driver compiles. */
  readonly readyByMs: number | null;
}

interface CallTime {
  start: number;
  ms: number;
}

interface LinkTime extends CallTime {
  query: CallTime | null;
}

// The KHR_parallel_shader_compile query three makes on an asynchronous compile.
const COMPLETION_STATUS_KHR = 0x91b1;

/** Observe the renderer's own checks. An extra link status query could stall the drawing thread. */
export class ProgramBuilds {
  private readonly hooks = new ProfileHooks();
  private readonly shaders = new WeakMap<WebGLShader, CallTime>();
  private readonly links = new WeakMap<WebGLProgram, LinkTime>();

  constructor(gl: WebGL2RenderingContext, now: () => number) {
    const { compileShader, linkProgram, getProgramInfoLog, getProgramParameter } = gl;
    this.hooks.replace(gl, 'compileShader', (shader) => {
      if (!this.hooks.active) return compileShader.call(gl, shader);
      const start = now();
      compileShader.call(gl, shader);
      this.shaders.set(shader, { start, ms: now() - start });
    });
    this.hooks.replace(gl, 'linkProgram', (program) => {
      if (!this.hooks.active) return linkProgram.call(gl, program);
      const start = now();
      linkProgram.call(gl, program);
      this.links.set(program, { start, ms: now() - start, query: null });
    });
    this.hooks.replace(gl, 'getProgramInfoLog', (program) => {
      const link = this.pending(program);
      if (!link) return getProgramInfoLog.call(gl, program);
      const start = now();
      const result = getProgramInfoLog.call(gl, program);
      link.query = { start, ms: now() - start };
      return result;
    });
    this.hooks.replace(gl, 'getProgramParameter', (program, parameter) => {
      const link = this.pending(program);
      if (!link) return getProgramParameter.call(gl, program, parameter);
      const start = now();
      const result = getProgramParameter.call(gl, program, parameter);
      if (
        parameter === gl.LINK_STATUS ||
        parameter === gl.ACTIVE_UNIFORMS ||
        parameter === gl.ACTIVE_ATTRIBUTES ||
        (parameter === COMPLETION_STATUS_KHR && result)
      )
        link.query = { start, ms: now() - start };
      return result;
    });
  }

  private pending(program: WebGLProgram): LinkTime | undefined {
    if (!this.hooks.active) return;
    const link = this.links.get(program);
    return link?.query === null ? link : undefined;
  }

  /** Only live programs built while the panel was measuring have a time. */
  snapshot(programs: THREE.WebGLRenderer['info']['programs']): ProgramBuild[] {
    const result: ProgramBuild[] = [];
    for (const program of programs ?? []) {
      const link = this.links.get(program.program as WebGLProgram);
      if (!link) continue;
      const vertex = this.shaders.get(program.vertexShader);
      const fragment = this.shaders.get(program.fragmentShader);
      if (!vertex || !fragment) continue;
      const start = Math.min(vertex.start, fragment.start);
      result.push({
        id: program.id,
        name: program.name || 'Program',
        compileMs: vertex.ms + fragment.ms,
        linkMs: link.ms,
        firstQueryMs: link.query?.ms ?? null,
        readyByMs: link.query ? link.query.start + link.query.ms - start : null,
      });
    }
    return result;
  }

  stop(): void {
    this.hooks.stop();
  }
}
