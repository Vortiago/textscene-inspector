// X3595 and a 17th sampler fail on D3D11 hardware. A lost or refused context follows a GPU crash.
const DRIVER_FAULT =
  /warning X3595|texture units while this GPU supports|Context Lost|CONTEXT_LOST_WEBGL|context could not be created/;

/** Keep the first fault first even when a shader error and a context loss arrive together. */
export function driverFaults(lines) {
  return lines.filter((line) => DRIVER_FAULT.test(line) || /^(error|pageerror|not drawn):/.test(line));
}
