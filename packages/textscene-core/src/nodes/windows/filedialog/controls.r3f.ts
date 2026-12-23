/** FileDialog draws as a ConfirmationDialog with the Controls its constructor builds above the buttons (`body.ts`). */

import { registerDialogControls } from '../acceptdialog/controls.r3f';
import { registerDialogBody } from '../acceptdialog/dialogParts';
import { controlSolverRegistry } from '../../../r3f/controls/native/solverRegistry';
import { FILE_DIALOG_BUILT_ICON_TYPES, fileDialogBody, fileDialogTextureSlots } from './body';
import { fileDialogFolders, resolveFileDialog } from './resolve';

controlSolverRegistry.registerTextureSlots('FileDialog', fileDialogTextureSlots);
registerDialogControls('FileDialog', FILE_DIALOG_BUILT_ICON_TYPES);
registerDialogBody('FileDialog', fileDialogBody);
controlSolverRegistry.registerDirectoryResolver('FileDialog', {
  folders: fileDialogFolders,
  resolve: resolveFileDialog,
});
