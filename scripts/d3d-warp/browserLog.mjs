const namespaces = process.env.DEBUG?.split(/[\s,]+/).filter(Boolean) ?? [];

// Playwright reads DEBUG when imported, before the WARP launcher runs.
if (!namespaces.includes('pw:browser')) process.env.DEBUG = [...namespaces, 'pw:browser'].join(',');
