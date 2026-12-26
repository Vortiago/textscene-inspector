import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, installStyle, paintedOutChromeCss } from '../visual/previewServer.mjs';
import { diffMask } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, shootCanvas } from './openFixture.mjs';

const FIXTURE = 'unit-spatial-shader-omni-spot.tscn';
const SOURCE = readFileSync(join(REPO_ROOT, 'scenes/fixtures', FIXTURE), 'utf8');
const PROJECT = join(REPO_ROOT, 'scenes/fixtures/positional-shadow-atlas-size/project.godot');
// A fill light keeps the editor's preview sun and its own shadow atlas out of the measurement.
const FILL = `
[node name="Fill" type="DirectionalLight3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 3, 0)
light_energy = 0.25
`;
const HARD = SOURCE.replace('light_size = 0.15', 'light_size = 0.0') + FILL;
const DUAL = HARD.replace('omni_range = 4.0', 'omni_range = 4.0\nomni_shadow_mode = 0');

function transmit(source, depth) {
  return source.replace(
    'void fragment() {',
    `void fragment() {
  SSS_STRENGTH = 1.0;
  SSS_TRANSMITTANCE_COLOR = vec4(1.0, 0.4, 0.2, 1.0);
  SSS_TRANSMITTANCE_DEPTH = ${depth.toFixed(1)};
  SSS_TRANSMITTANCE_BOOST = 1.0;
`
  );
}

function spot(name, height, hidden = false) {
  return `
[node name="${name}" type="SpotLight3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 0, 1, 0, -1, 0, 0, ${height}, 0)
visible = ${!hidden}
light_energy = 3.0
shadow_enabled = true
shadow_transmittance_bias = 0.5
spot_range = 5.0
spot_angle = 45.0
`;
}

// scene_forward_lights_inc.glsl:858-863
function neighbours(hidden = false) {
  const scene = SOURCE.split('[node name="ShadowedOmni"')[0].replace(
    'void fragment() {',
    'void fragment() {\n NORMAL = mat3(VIEW_MATRIX) * vec3(-1.0, 0.0, 0.0);'
  );
  // The bias at the right rim of Spot reaches the next slot, where Neighbour sees the floor up close.
  return scene + spot('Neighbour', 0.026, hidden) + spot('Spot', 1.5) + FILL;
}

/* global WebGL2RenderingContext */
// Read the driver's output at each draw of this scene's two-channel or single-float shadow atlas.
function observeAtlas(acrossSlots) {
  const seen = (globalThis.atlasWrites = { colour: 0, depth: 0 });
  const proto = WebGL2RenderingContext.prototype;
  const atlases = new WeakMap();
  let rightmost = 0;
  function watchSlot(gl, target) {
    const [x, y, side] = gl.getParameter(gl.VIEWPORT);
    if (x <= rightmost) return;
    rightmost = x;
    globalThis.readNeighbour = () => {
      const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      const pixel = new Uint8Array(4);
      try {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target);
        // At floor x = 1.3, the 0.5 bias projects to (1.1, 0.5) in Spot's slot.
        gl.readPixels(x + Math.floor(side / 10), y + side / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      } finally {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
      }
      return pixel[0] * 256 + pixel[1];
    };
  }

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
      const target = this.getParameter(this.DRAW_FRAMEBUFFER_BINDING);
      if (isAtlas(this, target)) {
        if (acrossSlots) watchSlot(this, target);
        if (this.getParameter(this.DRAW_BUFFER0) === this.NONE) seen.depth++;
        else {
          if (acrossSlots && seen.colour === 0) {
            // The refill samples depth with the attachment detached. Casters write to it.
            const attachment = this.getFramebufferAttachmentParameter(
              this.DRAW_FRAMEBUFFER,
              this.DEPTH_ATTACHMENT,
              this.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE
            );
            seen.refillFirst = attachment === this.NONE;
          }
          seen.colour++;
        }
      }
      return draw.apply(this, args);
    };
  }
}

async function render(browser, baseUrl, initial, edit, acrossSlots = false) {
  const label = 'shadow atlas';
  const { page, context, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: FIXTURE,
    label,
    // A 160px square canvas beside the editor and source panes on desktop.
    viewport: { width: 809, height: 204 },
    params: { renderThread: 'page' },
    initScripts: [
      [installStyle, paintedOutChromeCss({ canvas2D: false })],
      [observeAtlas, acrossSlots],
    ],
    beforeNavigation: async (page) => {
      // The project's 512px atlas keeps the live edits affordable on single-core SwiftShader.
      await page.route('**/fixtures/project.godot', (route) => route.fulfill({ path: PROJECT }));
      await page.route(`**/fixtures/${FIXTURE}`, (route) => route.fulfill({ body: initial }));
    },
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
      changed: diffMask(before, pixels, 0).diffPixels,
      writes: await page.evaluate(() => globalThis.atlasWrites),
      neighbour: acrossSlots ? await page.evaluate(() => globalThis.readNeighbour()) : undefined,
      diagnostics,
    };
  } finally {
    await context.close();
  }
}

export async function runShadowAtlasScenario(browser, baseUrl) {
  const results = [];
  for (const [name, initial, source, referenceStart] of [
    ['light size', HARD, HARD.replace('light_size = 0.0', 'light_size = 1.0')],
    ['transmittance', HARD, transmit(HARD, 1.0)],
    // A fresh load with Neighbour hidden never draws its slot. Prime the reference with both writing colour.
    [
      'transmittance across slots',
      neighbours(),
      transmit(neighbours(true), 12.0),
      transmit(neighbours(), 12.0),
    ],
    [
      'Dual Paraboloid with a hidden spot',
      DUAL,
      DUAL.replace('light_size = 0.0', 'light_size = 1.0').replace(
        'light_energy = 3.0',
        'light_energy = 3.0\nvisible = false'
      ),
    ],
  ]) {
    const edited = await render(browser, baseUrl, initial, source, Boolean(referenceStart));
    const reference = referenceStart
      ? await render(browser, baseUrl, referenceStart, source, true)
      : await render(browser, baseUrl, source);
    const difference = diffMask(edited.pixels, reference.pixels, 0).diffPixels;
    results.push({ name, difference, edited, reference });
  }
  return results;
}

export function checkShadowAtlas(gate, results) {
  for (const { name, difference, edited, reference } of results) {
    const label = `[shadow atlas, ${name}]`;
    const { depth, colour } = edited.initialWrites;
    gate.check(depth > 0 && !colour, `${label} expected only depth, saw ${depth} depth and ${colour} colour`);
    gate.check(edited.writes.colour > 0 && reference.initialWrites.colour > 0, `${label} missing raw depth`);
    gate.check(edited.changed > 0, `${label} the edit changed no pixels`);
    if (reference.neighbour !== undefined) {
      gate.check(
        edited.writes.refillFirst && edited.writes.colour > 1,
        `${label} expected the refill before the first caster`
      );
      gate.check(reference.neighbour > 0 && reference.neighbour < 65535, `${label} no neighbouring caster`);
      gate.check(
        edited.neighbour === reference.neighbour,
        `${label} neighbouring depth ${edited.neighbour} differs from ${reference.neighbour}`
      );
    }
    gate.check(difference === 0, `${label} ${difference} pixels differ from the reference`);
    checkDiagnostics(gate, label, edited.diagnostics);
    checkDiagnostics(gate, label, reference.diagnostics);
  }
}
