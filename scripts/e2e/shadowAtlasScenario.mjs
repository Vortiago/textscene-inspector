import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, installStyle, paintedOutChromeCss } from '../visual/previewServer.mjs';
import { diffMask } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, shootCanvas } from './openFixture.mjs';

const FIXTURE = 'unit-spatial-shader-omni-spot.tscn';
const SOURCE = readFileSync(join(REPO_ROOT, 'scenes/fixtures', FIXTURE), 'utf8');
const HARD = SOURCE.replace('light_size = 0.15', 'light_size = 0.0');
const DUAL = HARD.replace('omni_range = 4.0', 'omni_range = 4.0\nomni_shadow_mode = 0');
const TRANSMITTANCE = `
  SSS_STRENGTH = 1.0;
  SSS_TRANSMITTANCE_COLOR = vec4(1.0, 0.4, 0.2, 1.0);
  SSS_TRANSMITTANCE_DEPTH = 1.0;
  SSS_TRANSMITTANCE_BOOST = 1.0;
`;

/* global WebGL2RenderingContext */
// Read the driver's output at each draw of this scene's two-channel or single-float shadow atlas.
function observeAtlas() {
  const seen = (globalThis.atlasWrites = { colour: 0, depth: 0 });
  const proto = WebGL2RenderingContext.prototype;
  const atlases = new WeakMap();
  function isAtlas(gl, target) {
    if (!target) return false;
    if (atlases.has(target)) return atlases.get(target);
    const size = (part, type) => gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER, part, type);
    const match =
      size(gl.DEPTH_ATTACHMENT, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE) === gl.TEXTURE &&
      size(gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE) === gl.TEXTURE &&
      size(gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_BLUE_SIZE) === 0;
    atlases.set(target, match);
    return match;
  }
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = proto[name];
    proto[name] = function (...args) {
      if (isAtlas(this, this.getParameter(this.DRAW_FRAMEBUFFER_BINDING))) {
        if (this.getParameter(this.DRAW_BUFFER0) === this.NONE) seen.depth++;
        else seen.colour++;
      }
      return draw.apply(this, args);
    };
  }
}

async function render(browser, baseUrl, initial, edit) {
  const label = 'shadow atlas';
  const { page, context, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: FIXTURE,
    label,
    params: { renderThread: 'page' },
    initScripts: [
      [installStyle, paintedOutChromeCss({ canvas2D: false })],
      [observeAtlas, undefined],
    ],
    beforeNavigation: (page) =>
      page.route(`**/fixtures/${FIXTURE}`, (route) => route.fulfill({ body: initial })),
  });
  try {
    const before = await shootCanvas(page, label);
    const initialWrites = await page.evaluate(() => globalThis.atlasWrites);
    if (!edit) return { pixels: before, initialWrites, diagnostics };
    await page.evaluate((source) => {
      globalThis.atlasWrites.depth = globalThis.atlasWrites.colour = 0;
      globalThis.textscene.scene.setSource(source);
    }, edit);
    const pixels = await shootCanvas(page, label);
    return {
      pixels,
      initialWrites,
      changed: diffMask(before, pixels).diffPixels,
      writes: await page.evaluate(() => globalThis.atlasWrites),
      diagnostics,
    };
  } finally {
    await context.close();
  }
}

export async function runShadowAtlasScenario(browser, baseUrl) {
  const results = [];
  for (const [name, initial, source] of [
    ['light size', HARD, HARD.replace('light_size = 0.0', 'light_size = 1.0')],
    ['transmittance', HARD, HARD.replace('void fragment() {', 'void fragment() {' + TRANSMITTANCE)],
    [
      'Dual Paraboloid with the spot out of view',
      DUAL,
      DUAL.replace('light_size = 0.0', 'light_size = 1.0').replace(
        'light_energy = 3.0',
        'light_energy = 3.0\nvisible = false'
      ),
    ],
  ]) {
    const edited = await render(browser, baseUrl, initial, source);
    const fresh = await render(browser, baseUrl, source);
    const difference = diffMask(edited.pixels, fresh.pixels, 0).diffPixels;
    results.push({ name, difference, edited, fresh });
  }
  return results;
}

export function checkShadowAtlas(gate, results) {
  for (const { name, difference, edited, fresh } of results) {
    const label = `[shadow atlas, ${name}]`;
    const { depth, colour } = edited.initialWrites;
    gate.check(depth > 0 && !colour, `${label} expected only depth, saw ${depth} depth and ${colour} colour`);
    gate.check(edited.writes.colour > 0 && fresh.initialWrites.colour > 0, `${label} missing raw depth`);
    gate.check(edited.changed > 0, `${label} the edit changed no pixels`);
    gate.check(difference === 0, `${label} ${difference} pixels differ from a fresh load`);
    checkDiagnostics(gate, label, edited.diagnostics);
    checkDiagnostics(gate, label, fresh.diagnostics);
  }
}
