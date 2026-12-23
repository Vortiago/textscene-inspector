/**
 * The public entry point of `@textscene/core`, the TextScene Inspector library. It parses Godot .tscn files and renders
 * them with react-three-fiber. All visual and UI surface lives under `r3f/`. It re-exports only what a package
 * outside core imports, so no export here exists for core's own tests.
 */

export { TscnParser } from './parser/TscnParser';

export { isBinaryResourceType } from './resources/resourceProviderUtils';

export { overrideFilePaths, type SettingsFiles } from './resources/projectSettingsFile';

export { parseTscnContent } from './r3f/index';

export { ResourceLoader } from './resources/ResourceLoader';

export { recordFrames } from './r3f/frameProfile/frameProfile';
export { pinViewShaderTime, readViewEffectStages } from './r3f/frameProfile/frameRecorders';
