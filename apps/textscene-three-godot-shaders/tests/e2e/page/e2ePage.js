import './showcasePage.js';
import './meshPage.js';
import './skyPage.js';
import './canvasPage.js';
import './particlesPage.js';
import { checkFirstFrameRestore } from './framePixels.js';
import { checkTextureSwap } from './textureSwap.js';

globalThis.checkTextureSwap = checkTextureSwap;
globalThis.checkFirstFrameRestore = checkFirstFrameRestore;
globalThis.pageReady = true;
