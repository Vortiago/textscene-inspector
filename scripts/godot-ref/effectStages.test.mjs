import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { expect, it } from 'vitest';
import { writeEffectStages } from './effectStages.mjs';

async function scratch(finish) {
  const dir = await mkdtemp(join(tmpdir(), 'effect-stages-'));
  finish(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function stage(name, type, channels, width, data) {
  return {
    name,
    type,
    channels,
    width,
    height: data.length / (channels * width),
    base64: Buffer.from(data.buffer).toString('base64'),
  };
}

it('keeps exact stage hashes, repeated mip names, top-first depth samples and the raw fourth channel', async ({
  onTestFinished,
}) => {
  const dir = await scratch(onTestFinished);
  const stages = [
    stage('hiz', 'float', 1, 2, new Float32Array([0.25, 0, 0.5, NaN])),
    stage('hiz', 'float', 1, 1, new Float32Array([0])),
    stage('mip level', 'byte', 1, 3, new Uint8Array([15, 30, 45])),
    stage('trace', 'half', 4, 1, new Float16Array([0.5, 1.5, -1, 0])),
    stage('half normal roughness', 'byte', 4, 1, new Uint8Array([11, 39, 171, 200])),
  ];
  await writeEffectStages(dir, stages);
  const list = JSON.parse(await readFile(join(dir, 'stages.json'), 'utf8'));
  expect(list.map(({ white }) => white)).toEqual([0.5, 1, 45, 1, 255]);
  const pixels = [];
  for (const [i, item] of list.entries()) {
    const raw = await readFile(join(dir, item.file));
    expect(raw.toString('base64')).toBe(stages[i].base64);
    expect(item.sha256).toBe(createHash('sha256').update(raw).digest('hex'));
    const image = PNG.sync.read(await readFile(join(dir, item.preview)));
    expect([image.width, image.height]).toEqual([item.width, item.height]);
    pixels.push([...image.data]);
  }
  expect(pixels).toEqual([
    [128, 128, 128, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 255, 255],
    [0, 0, 0, 255],
    [85, 85, 85, 255, 170, 170, 170, 255, 255, 255, 255, 255],
    [128, 255, 0, 255],
    [11, 39, 171, 255],
  ]);
});

it('rejects an inconsistent target length before publishing the index', async ({ onTestFinished }) => {
  const dir = await scratch(onTestFinished);
  const source = stage('depth', 'float', 1, 3, new Float32Array(3));
  await expect(writeEffectStages(dir, [{ ...source, height: 2 }])).rejects.toThrow('depth');
  await expect(readFile(join(dir, 'stages.json'))).rejects.toMatchObject({ code: 'ENOENT' });
});
