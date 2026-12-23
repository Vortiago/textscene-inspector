import type { LintRule, Diagnostic, RuleContext } from '../../../../linter/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { SOFT_BODY_3D_ATTACHMENTS } from '../../../../godot/classdb/handRolledFamilies.js';
import { parseGodotFloat } from '../../../../godot/variant/number.js';
import { packedArrayForms } from '../../../../godot/variant/variantParser.js';
import { droppedWriteMessages, type DroppingFamily } from '../../../../linter/droppedWrites.js';
import { resourceSlotIsEmpty } from '../../../../linter/resourceChecker.js';
import {
  armDiagnostic,
  armEmits,
  groundedArm,
  pastCountArm,
  type RuleArms,
} from '../../../../linter/ruleArms.js';
import { intArrayElements } from '../../../../linter/validators/v/packedArrays.js';

const arms = {
  missingMesh: groundedArm('valid-softbody3d-mesh', { kind: 'configuration-warning' }),
  attachmentIndexOutOfRange: pastCountArm(
    SOFT_BODY_3D_ATTACHMENTS,
    'softbody3d-attachment-index-out-of-range'
  ),
} as const satisfies RuleArms<string>;

// soft_body_3d.cpp:401-407
function checkMesh({ node }: RuleContext): Diagnostic[] {
  if (!resourceSlotIsEmpty(node.rawProperties.mesh)) return [];
  return [armDiagnostic(arms.missingMesh, node, 'This body will be ignored until you set a mesh.')];
}

const PINNED_POINTS_FORMS = packedArrayForms('PackedInt32Array');

/** Null for an array Godot cannot read, which the validator of `pinned_points` reports. */
function pinnedPointCount(raw: string | undefined): number | null {
  if (raw === undefined) return 0;
  const elements = intArrayElements(PINNED_POINTS_FORMS, raw);
  return elements?.every((element) => parseGodotFloat(element) !== null) ? elements.length : null;
}

const ATTACHMENTS: DroppingFamily = {
  family: SOFT_BODY_3D_ATTACHMENTS,
  noun: 'attachment',
  refusal: `The attachment setter returns false at or past that length (${SOFT_BODY_3D_ATTACHMENTS.outOfBounds.at})`,
};

function checkAttachments({ node }: RuleContext): Diagnostic[] {
  const length = pinnedPointCount(node.rawProperties.pinned_points);
  if (length === null) return [];
  return droppedWriteMessages(ATTACHMENTS, node.rawProperties, { key: 'pinned_points', length }).map(
    (message) => armDiagnostic(arms.attachmentIndexOutOfRange, node, message)
  );
}

const softBody3DValidationRule: LintRule = {
  meta: {
    name: 'valid-softbody3d-properties',
    description:
      "Warns when a SoftBody3D has no mesh set, matching Godot's own configuration warning, and reports each attachments/<i>/… write that pinned_points drops",
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, 'SoftBody3D'),
    emits: armEmits(arms),
  },
  check: (context) => [...checkMesh(context), ...checkAttachments(context)],
};

ruleRegistry.register(softBody3DValidationRule);
