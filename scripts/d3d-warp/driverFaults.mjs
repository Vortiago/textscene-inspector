// X3595, a gradient read in a loop, fails on D3D11 hardware. A lost or refused context follows a GPU crash.
const DRIVER_FAULT = /warning X3595|Context Lost|CONTEXT_LOST_WEBGL|context could not be created/;

/** The console lines of a browser on D3D11 that show the driver failed to draw. */
export function driverFaults(lines) {
  return lines.filter((line) => DRIVER_FAULT.test(line));
}
