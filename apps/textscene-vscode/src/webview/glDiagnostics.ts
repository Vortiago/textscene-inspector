const shaderSources = new WeakMap<WebGLShader, string>();
const programLabels = new WeakMap<WebGLProgram, string>();
const drawnPrograms = new WeakSet<WebGLProgram>();
let programCount = 0;
let currentProgram: WebGLProgram | null = null;

function hashOf(text: string): string {
  let hash = 0;
  for (let index = 0; index < text.length; index++) hash = (hash * 31 + text.charCodeAt(index)) | 0;
  return (hash >>> 0).toString(16);
}

function nameOf(source: string): string {
  return /#define SHADER_NAME (\S+)/.exec(source)?.[1] ?? '?';
}

export function installGlDiagnostics(): void {
  const proto = WebGL2RenderingContext.prototype;
  const shaderSource = proto.shaderSource;
  proto.shaderSource = function (shader, source) {
    shaderSources.set(shader, source);
    shaderSource.call(this, shader, source);
  };
  const attachShader = proto.attachShader;
  const attached = new WeakMap<WebGLProgram, string[]>();
  proto.attachShader = function (program, shader) {
    const list = attached.get(program) ?? [];
    list.push(shaderSources.get(shader) ?? '');
    attached.set(program, list);
    attachShader.call(this, program, shader);
  };
  const linkProgram = proto.linkProgram;
  proto.linkProgram = function (program) {
    const sources = attached.get(program) ?? [];
    const label = `#${++programCount} ${nameOf(sources.join('\n'))} ${sources.map((s) => `${s.length}:${hashOf(s)}`).join(' ')}`;
    programLabels.set(program, label);
    console.log(`[gl-diag] link ${label}`);
    linkProgram.call(this, program);
    const linked = this.getProgramParameter(program, this.LINK_STATUS) as boolean;
    console.log(`[gl-diag] linked ${label} ${linked}`);
  };
  const useProgram = proto.useProgram;
  proto.useProgram = function (program) {
    currentProgram = program;
    useProgram.call(this, program);
  };
  for (const method of [
    'drawArrays',
    'drawElements',
    'drawArraysInstanced',
    'drawElementsInstanced',
  ] as const) {
    const draw = proto[method] as (...args: unknown[]) => void;
    (proto as unknown as Record<string, unknown>)[method] = function (
      this: WebGL2RenderingContext,
      ...args: unknown[]
    ) {
      const program = currentProgram;
      const isFirst = program !== null && !drawnPrograms.has(program);
      if (isFirst) console.log(`[gl-diag] draw ${programLabels.get(program!) ?? '?'}`);
      draw.apply(this, args);
      if (isFirst) {
        drawnPrograms.add(program!);
        this.getError();
        console.log(`[gl-diag] drawn ${programLabels.get(program!) ?? '?'}`);
      }
    };
  }
}
