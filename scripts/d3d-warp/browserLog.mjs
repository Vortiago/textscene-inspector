// Playwright reads DEBUG when imported. Include native GPU errors on local WARP runs too.
process.env.DEBUG ??= 'pw:browser';
