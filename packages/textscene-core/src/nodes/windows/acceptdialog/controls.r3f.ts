/**
 * A dialog is the root of its own Control canvas. Its layout fills the content rect with each authored
 * child (`dialogLayout.ts`). Its contents minimum, which `wrap_controls` reads, holds the message and
 * the buttons. Its internal Controls are the message, the class's body and the button row
 * (`dialogParts.ts`). `DialogChrome.tsx` paints the panel.
 */

import { registerWindowControls } from '../window/registerWindowControls.r3f';
import { registerInternalControls } from '../../../r3f/controls/native/internalControls';
import { DialogChrome } from './DialogChrome';
import {
  dialogContentsMinimumSize,
  dialogInternalLayout,
  dialogLayout,
  dialogLoadedMinimumSize,
} from './dialogLayout';
import { dialogInternalControls } from './dialogParts';

/** `dialogs.cpp:339-340,489` */
const DIALOG_BUTTON_TYPES = ['Button'];

/** Each registry matches one type name exactly. A dialog whose body builds more types lists `Button` too. */
export function registerDialogControls(
  typeName: string,
  builtIconTypes: readonly string[] = DIALOG_BUTTON_TYPES
): void {
  registerInternalControls(typeName, dialogInternalControls, dialogInternalLayout, { builtIconTypes });
  registerWindowControls({
    typeName,
    Component: DialogChrome,
    minimumSize: dialogContentsMinimumSize,
    layout: dialogLayout,
    loadedMinimumSize: dialogLoadedMinimumSize,
  });
}

registerDialogControls('AcceptDialog');
