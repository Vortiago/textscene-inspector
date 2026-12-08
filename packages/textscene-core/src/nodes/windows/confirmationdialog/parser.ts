/** The lenient parse of a ConfirmationDialog: the AcceptDialog parse plus its Cancel button's text. */

import type { OverrideLayer } from '../../../core/NodeRegistry';
import type { ParsedHeading } from '../../../parser/utils';
import { parseDialog, textOr, type DialogProperties } from '../acceptdialog/parser';
import { CONFIRMATION_DIALOG_DEFAULT_CANCEL_TEXT } from '../../../godot/scene/dialogs';

export interface ConfirmationDialogProperties extends DialogProperties {
  /** The Cancel button's label. */
  cancel_button_text: string;
}

export function parseConfirmationDialog(
  heading: ParsedHeading,
  properties: Record<string, string>,
  override?: OverrideLayer<ConfirmationDialogProperties>
): ConfirmationDialogProperties {
  return {
    ...parseDialog(heading, properties, override),
    cancel_button_text: textOr(properties.cancel_button_text, CONFIRMATION_DIALOG_DEFAULT_CANCEL_TEXT),
  };
}
