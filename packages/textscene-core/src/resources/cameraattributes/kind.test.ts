/** The `CAMERA_ATTRIBUTES` kind passes the table test every kind passes (ADR-0071). */
import { describeKindFromEveryOrigin } from '../reading/everyOrigin.testkit';
import { cameraAttributesKind } from './kind';
import type { CameraAttributes } from './types';

describeKindFromEveryOrigin([
  {
    kind: cameraAttributesKind(false),
    className: 'CameraAttributesPractical',
    body: 'exposure_multiplier = 2.0',
    expected: 2,
    summarise: (attributes: CameraAttributes) => attributes.exposureMultiplier,
  },
]);
