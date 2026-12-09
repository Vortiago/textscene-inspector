/** The `ENVIRONMENT` kind passes the table test every kind passes (ADR-0071). */
import { describeKindFromEveryOrigin } from '../reading/everyOrigin.testkit';
import { ENVIRONMENT, type DecodedEnvironment } from './kind';

describeKindFromEveryOrigin([
  {
    kind: ENVIRONMENT,
    className: 'Environment',
    body: [
      'background_mode = 2',
      'sky = SubResource("sky")',
      'glow_map = ExtResource("1_map")',
      'adjustment_color_correction = ExtResource("2_lut")',
    ].join('\n'),
    expected: {
      backgroundMode: 2,
      sky: 'SubResource("sky")',
      glowMap: 'ExtResource("1_map")',
      colorCorrection: 'ExtResource("2_lut")',
    },
    summarise: ({ properties, sky, glowMap, colorCorrection }: DecodedEnvironment) => ({
      backgroundMode: properties.background_mode,
      sky: sky?.ref,
      glowMap: glowMap?.ref,
      colorCorrection: colorCorrection?.ref,
    }),
  },
]);
