const shaderSources = new WeakMap<WebGLShader, string>();
const programLabels = new WeakMap<WebGLProgram, string>();
const drawnPrograms = new WeakSet<WebGLProgram>();
let programCount = 0;
let currentProgram: WebGLProgram | null = null;
const textureFormats = new WeakMap<WebGLTexture, string>();
const bufferSizes = new WeakMap<WebGLBuffer, number>();

function stateOf(gl: WebGL2RenderingContext, program: WebGLProgram): string {
  const samplers: string[] = [];
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  const savedUnit = gl.getParameter(gl.ACTIVE_TEXTURE) as number;
  for (let index = 0; index < count; index++) {
    const info = gl.getActiveUniform(program, index);
    if (
      !info ||
      (!/sampler/i.test(String(info.type)) &&
        ![0x8b5e, 0x8dc1, 0x8b62, 0x8dd2, 0x8dc4, 0x8b60, 0x8dd5, 0x8dd7, 0x8b5f].includes(info.type))
    )
      continue;
    const unit = gl.getUniform(program, gl.getUniformLocation(program, info.name)!) as number;
    gl.activeTexture(gl.TEXTURE0 + unit);
    const binding =
      info.type === 0x8dc1 || info.type === 0x8dc4 || info.type === 0x8dd7
        ? gl.TEXTURE_BINDING_2D_ARRAY
        : info.type === 0x8b5f
          ? gl.TEXTURE_BINDING_3D
          : info.type === 0x8b60
            ? gl.TEXTURE_BINDING_CUBE_MAP
            : gl.TEXTURE_BINDING_2D;
    const target =
      binding === gl.TEXTURE_BINDING_2D_ARRAY
        ? gl.TEXTURE_2D_ARRAY
        : binding === gl.TEXTURE_BINDING_3D
          ? gl.TEXTURE_3D
          : binding === gl.TEXTURE_BINDING_CUBE_MAP
            ? gl.TEXTURE_CUBE_MAP
            : gl.TEXTURE_2D;
    const texture = gl.getParameter(binding) as WebGLTexture | null;
    const params = texture
      ? [
          gl.TEXTURE_MIN_FILTER,
          gl.TEXTURE_MAG_FILTER,
          gl.TEXTURE_COMPARE_MODE,
          gl.TEXTURE_BASE_LEVEL,
          gl.TEXTURE_MAX_LEVEL,
        ]
          .map((name) => (gl.getTexParameter(target, name) as number).toString(16))
          .join('/')
      : '';
    samplers.push(
      `${info.name}:0x${info.type.toString(16)}@${unit}=${texture ? `${textureFormats.get(texture) ?? '?'} ${params}` : 'none'}`
    );
  }
  gl.activeTexture(savedUnit);
  const blocks: string[] = [];
  const blockCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORM_BLOCKS) as number;
  for (let index = 0; index < blockCount; index++) {
    const binding = gl.getActiveUniformBlockParameter(program, index, gl.UNIFORM_BLOCK_BINDING) as number;
    const needs = gl.getActiveUniformBlockParameter(program, index, gl.UNIFORM_BLOCK_DATA_SIZE) as number;
    const buffer = gl.getIndexedParameter(gl.UNIFORM_BUFFER_BINDING, binding) as WebGLBuffer | null;
    const offset = gl.getIndexedParameter(gl.UNIFORM_BUFFER_START, binding) as number;
    const size = gl.getIndexedParameter(gl.UNIFORM_BUFFER_SIZE, binding) as number;
    blocks.push(
      `${gl.getActiveUniformBlockName(program, index)}@${binding} needs ${needs} has ${buffer ? bufferSizes.get(buffer) : 'none'} +${offset}/${size}`
    );
  }
  const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING) ? 'fbo' : 'screen';
  return `${framebuffer} samplers [${samplers.join(', ')}] blocks [${blocks.join(', ')}]`;
}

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
  const record = (gl: WebGL2RenderingContext, target: number, text: string) => {
    const binding =
      target === gl.TEXTURE_2D_ARRAY
        ? gl.TEXTURE_BINDING_2D_ARRAY
        : target === gl.TEXTURE_3D
          ? gl.TEXTURE_BINDING_3D
          : target === gl.TEXTURE_2D
            ? gl.TEXTURE_BINDING_2D
            : gl.TEXTURE_BINDING_CUBE_MAP;
    const texture = gl.getParameter(binding) as WebGLTexture | null;
    if (texture) textureFormats.set(texture, text);
  };
  const texStorage2D = proto.texStorage2D;
  proto.texStorage2D = function (target, levels, format, width, height) {
    record(this, target, `storage2d f=0x${format.toString(16)} ${width}x${height} l${levels}`);
    texStorage2D.call(this, target, levels, format, width, height);
  };
  const texStorage3D = proto.texStorage3D;
  proto.texStorage3D = function (target, levels, format, width, height, depth) {
    record(this, target, `storage3d f=0x${format.toString(16)} ${width}x${height}x${depth} l${levels}`);
    texStorage3D.call(this, target, levels, format, width, height, depth);
  };
  const texImage2D = proto.texImage2D as (...args: unknown[]) => void;
  (proto as unknown as Record<string, unknown>).texImage2D = function (
    this: WebGL2RenderingContext,
    ...args: unknown[]
  ) {
    const [target, level, format] = args as number[];
    if (level === 0)
      record(
        this,
        target!,
        `image2d f=0x${format!.toString(16)} ${args.length > 6 ? `${args[3]}x${args[4]} t=0x${(args[7] as number).toString(16)}` : 'source'}`
      );
    texImage2D.apply(this, args);
  };
  const texImage3D = proto.texImage3D as (...args: unknown[]) => void;
  (proto as unknown as Record<string, unknown>).texImage3D = function (
    this: WebGL2RenderingContext,
    ...args: unknown[]
  ) {
    const [target, level, format, width, height, depth] = args as number[];
    if (level === 0)
      record(
        this,
        target!,
        `image3d f=0x${format!.toString(16)} ${width}x${height}x${depth} t=0x${(args[8] as number).toString(16)}`
      );
    texImage3D.apply(this, args);
  };
  const bufferData = proto.bufferData as (...args: unknown[]) => void;
  (proto as unknown as Record<string, unknown>).bufferData = function (
    this: WebGL2RenderingContext,
    ...args: unknown[]
  ) {
    const [target, data] = args as [number, number | ArrayBufferView];
    if (target === this.UNIFORM_BUFFER) {
      const buffer = this.getParameter(this.UNIFORM_BUFFER_BINDING) as WebGLBuffer | null;
      if (buffer) bufferSizes.set(buffer, typeof data === 'number' ? data : data.byteLength);
    }
    bufferData.apply(this, args);
  };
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
      if (isFirst)
        console.log(`[gl-diag] draw ${programLabels.get(program!) ?? '?'} ${stateOf(this, program!)}`);
      draw.apply(this, args);
      if (isFirst) {
        drawnPrograms.add(program!);
        this.getError();
        console.log(`[gl-diag] drawn ${programLabels.get(program!) ?? '?'}`);
      }
    };
  }
}
