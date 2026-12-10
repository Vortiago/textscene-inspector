/* global document */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const forwardPlus = readFileSync(new URL('./forwardPlus.frag', import.meta.url), 'utf8').replaceAll('\r', '');

const loopShader = (read) => `#version 300 es
precision highp float;
precision highp sampler2DShadow;
uniform sampler2DShadow shadowMap;
uniform int count;
in vec2 uv;
out vec4 colour;
void main() {
  float sum = 0.0;
  for (int i = 0; i < count; i++) sum += ${read};
  colour = vec4(sum);
}`;

const VARIANTS = {
  textureLod0: loopShader('textureLod(shadowMap, vec3(uv + float(i) * 0.01, 0.5), 0.0)'),
  texture: loopShader('texture(shadowMap, vec3(uv + float(i) * 0.01, 0.5))'),
  textureGradZero: loopShader(
    'textureGrad(shadowMap, vec3(uv + float(i) * 0.01, 0.5), vec2(0.0), vec2(0.0))'
  ),
  textureLodOffset0: loopShader(
    'textureLodOffset(shadowMap, vec3(uv + float(i) * 0.01, 0.5), 0.0, ivec2(1, 0))'
  ),
  forwardPlus,
};

const VERTEX = `#version 300 es
out vec2 uv;
out vec4 godot_clip_position;
flat out uint instance_index_interp;
out vec3 vertex_interp;
out vec3 normal_interp;
out vec2 uv_interp;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.5, 1.0);
  uv = corner;
  godot_clip_position = gl_Position;
  instance_index_interp = 0u;
  vertex_interp = vec3(corner, -1.0);
  normal_interp = vec3(0.0, 0.0, 1.0);
  uv_interp = corner;
}`;

function probe(page, fragment) {
  return page.evaluate(
    ({ vertex, fragment }) => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const debug = gl.getExtension('WEBGL_debug_shaders');
      const program = gl.createProgram();
      const shaders = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map((kind, index) => {
        const shader = gl.createShader(kind);
        gl.shaderSource(shader, index ? fragment : vertex);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        return shader;
      });
      gl.linkProgram(program);
      const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
      const hlsl = debug ? debug.getTranslatedShaderSource(shaders[1]) : '';
      const lines = hlsl.split('\n');
      const samples = {};
      for (const match of hlsl.matchAll(/\.(Sample\w*)\(/g)) samples[match[1]] = (samples[match[1]] ?? 0) + 1;
      const gradientLines = lines
        .map((line, index) => [index + 1, line])
        .filter(([, line]) => /\.SampleCmp\(|\.Sample\(|ddx|ddy/.test(line))
        .map(([index, line]) => `${index}: ${line.trim().slice(0, 160)}`);
      return {
        linked,
        hasDebug: Boolean(debug),
        log: (gl.getProgramInfoLog(program) ?? '').slice(0, 600),
        samples,
        gradientLines: gradientLines.slice(0, 30),
        line554: lines.slice(550, 558).map((line) => line.trim().slice(0, 200)),
      };
    },
    { vertex: VERTEX, fragment }
  );
}

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=d3d11-warp', '--ignore-gpu-blocklist', '--enable-privileged-webgl-extensions'],
});
const page = await browser.newPage();
for (const [name, fragment] of Object.entries(VARIANTS)) {
  try {
    console.log(`[hlsl-probe] ${name}: ${JSON.stringify(await probe(page, fragment), null, 1)}`);
  } catch (error) {
    console.log(`[hlsl-probe] ${name}: THREW ${String(error).slice(0, 300)}`);
  }
}
await browser.close();
