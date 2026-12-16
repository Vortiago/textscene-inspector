import { readFile } from 'node:fs/promises';

function highWaterBytes(status) {
  const kib = /^VmHWM:[ \t]+([0-9]+)[ \t]+kB[ \t]*$/m.exec(status)?.[1];
  const bytes = Number(kib) * 1024;
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
}

/** @canonical highest individual renderer RSS high-water mark since launch in this isolated browser */
export async function rendererMemory(frame, { platform = process.platform, read = readFile } = {}) {
  if (platform !== 'linux') return null;
  try {
    const page = typeof frame.page === 'function' ? frame.page() : frame;
    const browser = page.context().browser();
    const session = await browser.newBrowserCDPSession();
    let processes;
    try {
      processes = (await session.send('SystemInfo.getProcessInfo')).processInfo;
    } finally {
      await session.detach();
    }
    const ids = new Set();
    for (const { type, id } of processes) {
      if (type !== 'renderer') continue;
      if (!Number.isSafeInteger(id) || id < 1) return null;
      ids.add(id);
    }
    if (!ids.size) return null;
    let peakRendererRssBytes = 0;
    for (const id of ids) {
      const peak = highWaterBytes(await read(`/proc/${id}/status`, 'utf8'));
      if (peak === null) return null;
      peakRendererRssBytes = Math.max(peakRendererRssBytes, peak);
    }
    return { rendererCount: ids.size, peakRendererRssBytes };
  } catch {
    return null;
  }
}
