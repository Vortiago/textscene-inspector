/**
 * The source that calls `script` with `argument`, for a worker that cannot take a function.
 *
 * @canonical The source that calls a script with an argument, for a worker
 */
export const callSource = ([script, argument]) => `(${script})(${JSON.stringify(argument)});`;

/**
 * Runs `sources` first in each page worker: Playwright evaluates in a worker only once it has started.
 *
 * @canonical Scripts run first in each page worker
 */
export function runFirstInWorkers(sources) {
  const prefix = sources.join('\n') + '\n';
  const scriptUrl = (parts) => nativeCreateObjectURL(new Blob(parts, { type: 'text/javascript' }));
  const nativeCreateObjectURL = URL.createObjectURL;
  const nativeRevokeObjectURL = URL.revokeObjectURL;
  // A blob worker's own script is read from its blob, as a webview's CSP admits only `blob:` workers.
  const blobs = new Map();
  URL.createObjectURL = (object) => {
    const url = nativeCreateObjectURL(object);
    if (object instanceof Blob) blobs.set(url, object);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    blobs.delete(url);
    nativeRevokeObjectURL(url);
  };
  const first = scriptUrl([prefix]);
  const NativeWorker = globalThis.Worker;
  globalThis.Worker = class PrefixedWorker extends NativeWorker {
    constructor(url, options) {
      const own = new URL(url, globalThis.location.href).href;
      const blob = blobs.get(own);
      super(blob ? scriptUrl([prefix, blob]) : scriptUrl([loadAfter(first, own, options?.type)]), options);
    }
  };
  // Static imports, not `await import`: a module worker drops messages until its module has run.
  function loadAfter(firstUrl, ownUrl, type) {
    const [firstLiteral, ownLiteral] = [JSON.stringify(firstUrl), JSON.stringify(ownUrl)];
    return type === 'module'
      ? `import ${firstLiteral};\nimport ${ownLiteral};`
      : `importScripts(${firstLiteral}, ${ownLiteral});`;
  }
}
