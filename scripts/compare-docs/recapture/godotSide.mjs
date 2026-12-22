/** The reference side: real Godot, one sheet image at a time. */

import { mkdirSync, writeFileSync } from 'node:fs';
import { renderReferenceImage } from '../referenceImage.mjs';
import { IMAGES_DIR as IMAGES } from '../sheetSources.mjs';
import { godotScenePath, imgPath, modePath } from './targets.mjs';

export async function captureGodot(targets) {
  mkdirSync(IMAGES, { recursive: true });
  const modes = new Map();
  const failures = [];
  for (const [i, t] of targets.entries()) {
    process.stdout.write(`[godot] ${i + 1}/${targets.length} ${t.image} … `);
    try {
      const { mode } = await renderReferenceImage({
        scene: godotScenePath(t.fixture),
        out: imgPath(t.image, 'godot'),
        sceneCamera: Boolean(t.camera),
        // The editor animates particles, a paused reference draws frame 0. The
        // sheet names the instant, so both sides are captured at it.
        particles: t.particles,
      });
      if (mode) {
        modes.set(t.image, mode);
        // Beside the image, so a later `--ours` run reads it instead of the PNG
        // size, which does not identify the workspace.
        writeFileSync(modePath(imgPath(t.image, 'godot')), `${mode}\n`);
      }
      console.log(`ok (${mode ?? '?'})`);
    } catch (error) {
      console.log(`FAILED: ${error.message.split('\n')[0]}`);
      failures.push({ image: t.image, error: error.message.split('\n')[0] });
    }
  }
  return { modes, failures };
}
