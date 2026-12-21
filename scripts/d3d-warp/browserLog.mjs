import { stripVTControlCharacters } from 'node:util';

const namespaces = process.env.DEBUG?.split(/[\s,]+/).filter(Boolean) ?? [];

// Playwright reads DEBUG when imported, before the WARP launcher runs.
if (!namespaces.includes('pw:browser')) process.env.DEBUG = [...namespaces, 'pw:browser'].join(',');

// Chrome also logs unrelated service errors. Keep GPU failures, leaving all raw output intact.
const GPU_FAILURE =
  /GPU process (?:exited|crashed|isn.t usable|launch failed)|DXGI_ERROR_|D3D11.*(?:failed|error)|device (?:removed|lost|hung)|warning X3595/i;

/** Playwright writes pw:browser to stderr. Draws run serially, each with its own log window. */
export function observeBrowserLog(onFailure) {
  const stream = process.stderr;
  const write = stream.write;
  let reported = false;
  let pending = '';
  function inspect(raw) {
    const line = stripVTControlCharacters(raw);
    if (!reported && line.includes('pw:browser') && GPU_FAILURE.test(line)) {
      reported = true;
      onFailure(line.trim());
    }
  }
  stream.write = function (chunk, ...args) {
    const result = write.call(this, chunk, ...args);
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) inspect(line);
    return result;
  };
  return () => {
    stream.write = write;
    inspect(pending);
  };
}
