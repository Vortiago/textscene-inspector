import { ShadingLanguageError } from '../../../../packages/textscene-core/src/shaders/language/shadingLanguageError.ts';
import { parsedShader } from '../../../../packages/textscene-core/src/shaders/language/parseShader.ts';
import { transpileParsedShader } from '../../../../packages/textscene-core/src/shaders/language/transpile.ts';
import { isBackBufferHint } from '../../../../packages/textscene-core/src/shaders/language/shaderTree.ts';
import { transpileParsedSky } from '../../../../packages/textscene-core/src/shaders/sky/transpileSky.ts';
import { transpileParsedParticles } from '../../../../packages/textscene-core/src/shaders/particles/transpileParticles.ts';
import { transpileSpatial } from '../../../../packages/textscene-core/src/shaders/spatial/transpileSpatial.ts';
import { transpileCanvasItem } from '../../../../packages/textscene-core/src/shaders/canvas/transpileCanvas.ts';

/** The entry of each shader type that links into a template of Godot's, as a user calls it. */
const TEMPLATE_ENTRIES = {
  sky: (parsed) => transpileParsedSky(parsed, ''),
  particles: (parsed) => transpileParsedParticles(parsed, ''),
};

/**
 * The entry of a shader with an `instance` or `global` uniform, or a read of a frame's buffer: only a
 * template's draw binds those.
 */
const TEMPLATE_DRAW_ENTRIES = {
  spatial: (_parsed, text) => transpileSpatial(text),
  canvas_item: (_parsed, text) => transpileCanvasItem(text),
};

function entryOf({ tree }) {
  const needsTemplateDraw = tree.uniforms.some(
    ({ scope, hint }) => scope === 'instance' || scope === 'global' || isBackBufferHint(hint)
  );
  const templateEntry = needsTemplateDraw ? TEMPLATE_DRAW_ENTRIES[tree.shaderType] : undefined;
  return TEMPLATE_ENTRIES[tree.shaderType] ?? templateEntry ?? transpileParsedShader;
}

/** A throw other than a refusal is a crash, kept as its text. */
function verdictOf(run) {
  try {
    run();
    return { accepted: true };
  } catch (error) {
    if (!(error instanceof ShadingLanguageError)) return { crashed: String(error?.stack ?? error) };
    const { reason: message, line, owner } = error;
    return { accepted: false, message, line, ...(owner && { owner }) };
  }
}

/** The verdict on `text` of the whole transpiler, as a user calls it. */
export const transpilerVerdict = (text) =>
  verdictOf(() => {
    const parsed = parsedShader(text);
    entryOf(parsed)(parsed, text);
  });

/** The verdict on `text` of the preprocessor and the parser alone. */
export const parserVerdict = (text) => verdictOf(() => parsedShader(text));

/** `transpiled`, `refused as Godot refuses`, `not transpiled yet` with the owner, or `mismatch`. */
export function judge(godot, transpiler) {
  if (transpiler.crashed) return mismatch(`the transpiler crashed: ${transpiler.crashed}`);
  if (transpiler.owner)
    return { state: 'not transpiled yet', owner: transpiler.owner, detail: transpiler.message };
  if (godot.accepted && transpiler.accepted) return { state: 'transpiled' };
  if (godot.accepted)
    return mismatch(`Godot accepts it, the transpiler refuses: ${describeVerdict(transpiler)}`);
  if (transpiler.accepted)
    return mismatch(`Godot refuses it (${describeVerdict(godot)}), the transpiler accepts`);
  if (godot.message === transpiler.message && godot.line === transpiler.line) {
    return { state: 'refused as Godot refuses' };
  }
  return mismatch(`Godot: ${describeVerdict(godot)}, the transpiler: ${describeVerdict(transpiler)}`);
}

const describeVerdict = ({ message, line }) => `line ${line}: ${message}`;

const mismatch = (detail) => ({ state: 'mismatch', detail });
