import { createCaptureContext, openScene, sceneStillLoading } from '../visual/previewServer.mjs';
import { observeBrowserLog } from './browserLog.mjs';
import { driverFaults } from './driverFaults.mjs';

/** Long enough for a lost context to reach the page after the first frames of every program. */
const DRAW_MS = 5000;

/** Keep the first native and page failures visible even if opening the scene then times out. */
export async function drawScene(browser, baseUrl, scene) {
  const faults = [];
  let pageFailed = false;
  let refused = false;
  const stop = observeBrowserLog((line) => faults.push(`first native: ${line}`));
  let context;
  try {
    context = await createCaptureContext(browser, {
      frameOnOpen: !scene.inGameFrame,
      inGameFrame: scene.inGameFrame ?? null,
    });
    const page = await context.newPage();
    const report = (line) => {
      if (driverFaults([line]).length) {
        if (!pageFailed) faults.push(`first page: ${line}`);
        pageFailed = true;
        if (/context could not be created/.test(line)) refused = true;
      }
      console.log(`[d3d]   ${scene.name} ${line}`);
    };
    page.on('console', (message) => {
      if (message.type() === 'debug') return;
      report(`${message.type()}: ${message.text()}`);
    });
    page.on('pageerror', (error) => report(`pageerror: ${error}`));
    page.on('crash', () => report('Context Lost: the page crashed'));
    const { target, reason } = await openScene(page, baseUrl, scene.file);
    if (!target) faults.push(`not drawn: ${reason}`);
    else {
      const loading = await sceneStillLoading(page);
      if (loading) faults.push(`not drawn: ${loading}`);
      else await page.waitForTimeout(DRAW_MS);
    }
  } catch (error) {
    console.error(`[d3d] ${scene.name}`, error);
    faults.push(`not drawn: ${error}`);
  } finally {
    try {
      await context?.close();
    } catch (error) {
      console.error(`[d3d] ${scene.name}`, error);
      faults.push(`close failed: ${error}`);
    } finally {
      stop();
    }
  }
  if (faults.length) console.error(`[d3d] ${scene.name}: ${faults.join(' | ')}`);
  return { faults, refused };
}
