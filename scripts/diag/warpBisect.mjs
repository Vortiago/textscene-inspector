/* global document, WebGL2RenderingContext */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const source = readFileSync(new URL('./forwardPlus.frag', import.meta.url), 'utf8').replaceAll('\r', '');
const lines = source.split('\n');

function functionSpans() {
  const spans = [];
  lines.forEach((line, start) => {
    const match = /^([A-Za-z_][A-Za-z0-9_]*) ([A-Za-z_][A-Za-z0-9_]*) ?\(.*\) \{$/.exec(line);
    if (!match || match[2] === 'main') return;
    const end = lines.findIndex((other, index) => index > start && other === '}');
    spans.push({ type: match[1], name: match[2], start, end });
  });
  return spans;
}

function stubbed(spans) {
  const out = [...lines];
  for (const { type, start, end } of spans) {
    for (let index = start + 1; index < end; index++) out[index] = '';
    out[start + 1] = type === 'void' ? '' : `\t${type} stubResult; return stubResult;`;
  }
  return out.join('\n');
}

const VERTEX = `#version 300 es
out vec4 godot_clip_position;
flat out uint instance_index_interp;
out vec3 vertex_interp;
out vec3 normal_interp;
out vec2 uv_interp;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.5, 1.0);
  godot_clip_position = gl_Position;
  instance_index_interp = 0u;
  vertex_interp = vec3(corner, -1.0);
  normal_interp = vec3(0.0, 0.0, 1.0);
  uv_interp = corner;
}`;

async function drawIn(page, fragment, target, viewSize) {
  return page.evaluate(
    ({ vertex, fragment, target, viewSize }) => {
      const canvas = document.createElement('canvas');
      canvas.width = viewSize[0];
      canvas.height = viewSize[1];
      const gl = canvas.getContext('webgl2');
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '?';
      const program = gl.createProgram();
      for (const [kind, text] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ]) {
        const shader = gl.createShader(kind);
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          return { renderer, result: `compile: ${gl.getShaderInfoLog(shader)}` };
        gl.attachShader(program, shader);
      }
      const linkStart = performance.now();
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        return { renderer, result: `link: ${gl.getProgramInfoLog(program)}` };
      const linkMs = Math.round(performance.now() - linkStart);
      gl.useProgram(program);
      const blocks = gl.getProgramParameter(program, gl.ACTIVE_UNIFORM_BLOCKS);
      for (let index = 0; index < blocks; index++) {
        const size = gl.getActiveUniformBlockParameter(program, index, gl.UNIFORM_BLOCK_DATA_SIZE);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
        gl.bufferData(gl.UNIFORM_BUFFER, size, gl.STATIC_DRAW);
        gl.uniformBlockBinding(program, index, index);
        gl.bindBufferBase(gl.UNIFORM_BUFFER, index, buffer);
      }
      const uniforms = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
      let unit = 0;
      for (let index = 0; index < uniforms; index++) {
        const info = gl.getActiveUniform(program, index);
        if (
          !/SAMPLER/.test(
            Object.keys(WebGL2RenderingContext).find((key) => WebGL2RenderingContext[key] === info.type) ?? ''
          )
        )
          continue;
        gl.uniform1i(gl.getUniformLocation(program, info.name), unit++);
      }
      if (target === 'half') {
        gl.getExtension('EXT_color_buffer_float');
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, viewSize[0], viewSize[1]);
        gl.bindTexture(gl.TEXTURE_2D, null);
        const framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      }
      gl.viewport(0, 0, viewSize[0], viewSize[1]);
      const drawMs = [];
      const pixel = target === 'half' ? new Float32Array(4) : new Uint8Array(4);
      for (let pass = 0; pass < 3; pass++) {
        const drawStart = performance.now();
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, target === 'half' ? gl.FLOAT : gl.UNSIGNED_BYTE, pixel);
        drawMs.push(Math.round(performance.now() - drawStart));
      }
      const error = gl.getError();
      return { renderer, result: gl.isContextLost() ? 'CONTEXT LOST' : `ok error=${error}`, linkMs, drawMs };
    },
    { vertex: VERTEX, fragment, target, viewSize }
  );
}

async function run(label, fragment, args, target, viewSize = [640, 360]) {
  const browser = await chromium.launch({ channel: 'chrome', args });
  try {
    const page = await browser.newPage();
    const outcome = await Promise.race([
      drawIn(page, fragment, target, viewSize),
      new Promise((resolve) => setTimeout(() => resolve({ result: 'TIMEOUT' }), 120_000)),
    ]);
    console.log(
      `[warp-bisect] ${args.join(' ')} ${target} ${viewSize.join('x')} ${label}: ${JSON.stringify(outcome)}`
    );
  } catch (error) {
    console.log(
      `[warp-bisect] ${args.join(' ')} ${target} ${viewSize.join('x')} ${label}: THREW ${String(error).slice(0, 200)}`
    );
  } finally {
    await browser.close().catch(() => {});
  }
}

const spans = functionSpans();
const warp = ['--use-angle=d3d11-warp', '--ignore-gpu-blocklist'];
console.log(`[warp-bisect] ${spans.length} functions`);
await run('original', source, warp, 'screen', [64, 64]);
await run('original', source, warp, 'screen', [1280, 720]);
await run('original', source, warp, 'half', [1280, 720]);
await run('original', source, warp, 'screen');
await run('all stubbed', stubbed(spans), warp, 'screen');
for (const span of spans) await run(`stub ${span.name}`, stubbed([span]), warp, 'screen');
