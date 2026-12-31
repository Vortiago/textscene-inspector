import { AlphaAntiAliasing } from '../rendering/materials/alphaAntialiasing.js';
import { TextureFilter } from '../rendering/materials/textureFilter.js';
import { Transparency } from '../rendering/materials/transparency.js';
import { materialFor2dProperties } from '../rendering/materials/materialFor2d.js';

// root_motion_view.h:41
export const ROOT_MOTION_VIEW_DEFAULTS = Object.freeze({
  cell_size: 1,
  radius: 10,
  color: Object.freeze({ r: 0.5, g: 0.5, b: 1, a: 1 }),
});

// root_motion_view.cpp:170
export const ROOT_MOTION_VIEW_AABB_HEIGHT = 0.001;

// root_motion_view.cpp:85
export const ROOT_MOTION_VIEW_MATERIAL = materialFor2dProperties({
  shaded: false,
  transparency: Transparency.ALPHA,
  doubleSided: false,
  billboard: false,
  billboardY: false,
  msdf: false,
  noDepth: false,
  fixedSize: false,
  filter: TextureFilter.LINEAR_WITH_MIPMAPS,
  alphaAntialiasing: AlphaAntiAliasing.ALPHA_ANTIALIASING_OFF,
  textureRepeat: false,
});
