import { describe, it } from 'vitest';
import { expectDiagnostic, expectNoDiagnostic } from '../../../linter/testing/testkit';
import './linterValidators';

function sceneWithTexture(properties: string): string {
  return `[gd_scene format=3]

[sub_resource type="GradientTexture1D" id="GradientTexture1D_1"]
${properties}

[node name="Root" type="Node3D"]
`;
}

describe('GradientTexture1D validators', () => {
  it('accepts a width inside the setter range', () => {
    expectNoDiagnostic(sceneWithTexture('width = 16384'), { prop: 'width' });
  });

  it('errors on a width of 0, which the setter refuses (edge case)', () => {
    expectDiagnostic(sceneWithTexture('width = 0'), { prop: 'width', severity: 'error' });
  });

  it('errors on a use_hdr that is no bool (error case)', () => {
    expectDiagnostic(sceneWithTexture('use_hdr = "yes"'), { prop: 'use_hdr', severity: 'error' });
  });
});
