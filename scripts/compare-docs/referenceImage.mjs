import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { renderReference, renderWhereSettingsReach } from '../godot-ref/run.mjs';
import { writeChangedImage } from '../visual/preview/capture.mjs';

/**
 * `renderReference` into a scratch folder, so the file at `out` changes only when its pixels do.
 * @canonical write Godot's picture of a scene over a committed image only when its pixels changed
 */
export async function renderReferenceImage({ out, mode: asked, ...options }) {
  const scratch = await mkdtemp(join(tmpdir(), 'reference-image-'));
  try {
    const drawn = join(scratch, basename(out));
    const { mode } = await renderWhereSettingsReach(
      (renderMode) => renderReference({ ...options, mode: renderMode, out: drawn }),
      asked
    );
    writeChangedImage(out, await readFile(drawn));
    return { mode };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
