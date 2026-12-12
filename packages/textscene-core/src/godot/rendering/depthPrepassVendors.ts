/** `rendering/driver/depth_prepass/disable_for_vendors`' default (`rendering_server.cpp:3747`). */
export const DEPTH_PREPASS_DISABLED_VENDORS = 'PowerVR,Mali,Adreno,Apple';

/**
 * Whether gl_compatibility draws no depth prepass on the GPU `glRenderer` (`config.cpp:194-207`).
 * @perFrame
 */
export function vendorDisablesDepthPrepass(glRenderer: string, disabledVendors: string): boolean {
  const name = glRenderer.toLowerCase();
  const vendors = disabledVendors.split(',');
  for (let i = 0; i < vendors.length; i++) {
    const vendor = vendors[i]!.trim();
    if (vendor !== '' && name.includes(vendor.toLowerCase())) return true;
  }
  return false;
}
