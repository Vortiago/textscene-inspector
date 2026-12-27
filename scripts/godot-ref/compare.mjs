#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

function view(row) {
  const { label, fixture, mode, browser, renderer, rootWindow, camera, canvas, priorSizes, width, height } =
    row;
  const { adapter, driver, method, version } = renderer ?? {};
  if (![fixture, mode, browser, adapter, driver, method, version].every((v) => typeof v === 'string' && v))
    throw new Error(`Missing renderer or capture details for ${label}`);
  for (const frame of [row.godot, row.preview]) {
    if (
      !Number.isInteger(width) ||
      width <= 0 ||
      !Number.isInteger(height) ||
      height <= 0 ||
      frame?.width !== width ||
      frame.height !== height ||
      typeof frame.rgbaSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(frame.rgbaSha256)
    )
      throw new Error(`Missing or mismatched frame identity for ${label}`);
  }
  if (
    !Number.isInteger(row.over?.pixels) ||
    row.over.pixels < 0 ||
    row.over.pixels > width * height ||
    !Number.isFinite(row.meanChannelError) ||
    row.meanChannelError < 0 ||
    !Number.isInteger(row.maxChannelDelta) ||
    row.maxChannelDelta < row.meanChannelError ||
    row.maxChannelDelta > 255
  )
    throw new Error(`Missing pixel measurements for ${label}`);
  return {
    fixture,
    mode,
    browser,
    adapter,
    driver,
    method,
    version,
    rootWindow,
    camera,
    canvas,
    priorSizes,
    width,
    height,
  };
}

function checkedHistory({ freshFrame, label }) {
  if (freshFrame?.changedPixels !== 0 || freshFrame.sizeMismatch !== undefined)
    throw new Error(`Stale or missing fresh frame for ${label}`);
  const { resize } = freshFrame;
  if (resize === undefined) return;
  for (const count of [resize?.directPixels, resize?.godotPixels])
    if (!Number.isInteger(count) || count <= 0)
      throw new Error(`Expected positive resize pixel counts for ${label}, got ${JSON.stringify(resize)}`);
  return resize;
}

/** Compare two ref:diff reports in capture order, including each --views check of a live frame. */
export function compareReferences(before, after) {
  const { capture, overDelta, rows } = before;
  if (
    !Array.isArray(capture?.fixtures) ||
    !capture.fixtures.length ||
    !isDeepStrictEqual(capture, after.capture) ||
    !Number.isInteger(overDelta) ||
    overDelta < 0 ||
    overDelta > 255 ||
    overDelta !== after.overDelta
  )
    throw new Error('Different or missing capture settings');
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(after.rows) || rows.length !== after.rows.length)
    throw new Error('Different or missing capture rows');
  const views = [];
  const resizes = [];
  let freshChecks = 0;
  for (const [index, a] of rows.entries()) {
    const b = after.rows[index];
    const { label } = a;
    if (!label || label !== b.label || !a.browser || a.browser !== b.browser)
      throw new Error(`Different view or browser at row ${index + 1}`);
    if (a.failed || b.failed || a.sizeMismatch || b.sizeMismatch) throw new Error(`Unmeasured view ${label}`);
    if (a.freshFrame || b.freshFrame) {
      const first = checkedHistory(a);
      const second = checkedHistory(b);
      if (Boolean(first) !== Boolean(second)) throw new Error(`Different resize history for ${label}`);
      if (first) resizes.push({ label, before: first, after: second });
      freshChecks++;
      continue;
    }
    if (!isDeepStrictEqual(view(a), view(b))) throw new Error(`Different view settings for ${label}`);
    // Godot can emit different sub-particles at the same settings, so only compare against identical pixels.
    const godotChanged = a.godot.rgbaSha256 !== b.godot.rgbaSha256;
    const previewChanged = a.preview.rgbaSha256 !== b.preview.rgbaSha256;
    const delta = godotChanged
      ? null
      : {
          meanChannelError: b.meanChannelError - a.meanChannelError,
          maxChannelDelta: b.maxChannelDelta - a.maxChannelDelta,
          overPixels: b.over.pixels - a.over.pixels,
        };
    views.push({ label, godotChanged, previewChanged, delta });
  }
  if (!views.length) throw new Error('No measured views');
  return { capture, overDelta, freshChecks, views, resizes };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
  if (
    positionals.length !== 2 ||
    (values.out && positionals.some((path) => resolve(path) === resolve(values.out)))
  )
    throw new Error('Usage: pnpm ref:compare before.json after.json [--out comparison.json]');
  const [before, after] = await Promise.all(
    positionals.map(async (path) => JSON.parse(await readFile(path, 'utf8')))
  );
  const result = compareReferences(before, after);
  if (values.out)
    await writeFile(values.out, JSON.stringify({ files: positionals, ...result }, null, 2) + '\n');
  console.table(
    result.views.map(({ label, godotChanged, previewChanged, delta }) => ({
      view: label,
      Godot: godotChanged ? 'changed' : 'same',
      preview: previewChanged ? 'changed' : 'same',
      'Δ mean /255': delta?.meanChannelError.toFixed(6) ?? 'n/a',
      'Δ max /255': delta?.maxChannelDelta ?? 'n/a',
      [`Δ pixels over ${result.overDelta}/255`]: delta?.overPixels ?? 'n/a',
    }))
  );
  if (result.resizes.length)
    console.table(
      result.resizes.map(({ label, before, after }) => ({
        'pixels different from direct open': label,
        'preview before': before.directPixels,
        'preview after': after.directPixels,
        'Godot before': before.godotPixels,
        'Godot after': after.godotPixels,
      }))
    );
  if (result.freshChecks) console.log(`${result.freshChecks} fresh-frame checks passed on both sides.`);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
