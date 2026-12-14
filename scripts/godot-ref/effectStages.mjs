import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';

/** The comparison browser and node share the host's native byte order. */
function valuesOf({ name, width, height, type, channels }, bytes) {
  const Type = { byte: Uint8Array, half: Float16Array, float: Float32Array }[type];
  if (
    !Type ||
    (channels !== 1 && channels !== 4) ||
    bytes.length !== width * height * channels * Type.BYTES_PER_ELEMENT
  )
    throw new Error(`Unexpected ${type} readback size for ${name} at ${width}x${height}`);
  return new Type(bytes.buffer, bytes.byteOffset, bytes.byteLength / Type.BYTES_PER_ELEMENT);
}

const byte = (value) => Math.round(Math.min(1, Math.max(0, value)) * 255);

/** Godot's effect buffers already start at the top row. Leave RGB in the stored colour space. */
function previewOf(stage, bytes) {
  const values = valuesOf(stage, bytes);
  const image = new PNG({ width: stage.width, height: stage.height });
  const { channels } = stage;
  let white = stage.type === 'byte' ? 255 : 1;
  if (channels === 1) {
    let peak = 0;
    for (const value of values) if (Number.isFinite(value)) peak = Math.max(peak, value);
    if (peak > 0) white = peak;
  }
  for (let i = 0, offset = 0; i < values.length; i += channels, offset += 4) {
    const red = values[i],
      green = channels === 1 ? red : values[i + 1],
      blue = channels === 1 ? red : values[i + 2];
    const valid = Number.isFinite(red) && Number.isFinite(green) && Number.isFinite(blue);
    image.data[offset] = valid ? byte(red / white) : 255;
    image.data[offset + 1] = valid ? byte(green / white) : 0;
    image.data[offset + 2] = valid ? byte(blue / white) : 255;
    image.data[offset + 3] = 255;
  }
  return { png: PNG.sync.write(image), white };
}

/** Keep the raw checksum authoritative. The opaque preview can clip HDR and omits the fourth channel. */
export async function writeEffectStages(dir, stages) {
  await mkdir(dir, { recursive: true });
  const listed = [];
  for (const [index, { base64, ...stage }] of stages.entries()) {
    const stem = `${index}-${stage.name.replaceAll(' ', '-')}`;
    const file = stem + '.bin',
      preview = stem + '.png';
    const bytes = Buffer.from(base64, 'base64');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const { png, white } = previewOf(stage, bytes);
    await writeFile(join(dir, file), bytes);
    await writeFile(join(dir, preview), png);
    listed.push({ ...stage, file, sha256, preview, white });
  }
  await writeFile(join(dir, 'stages.json'), JSON.stringify(listed, null, 2) + '\n');
}
