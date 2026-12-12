import { describe, it } from 'vitest';
import { expectDiagnostic, expectNoDiagnostic } from '../../../linter/testing/testkit';
import './linterValidators';

function sceneWith(type: string, properties: string): string {
  return `[gd_scene format=3]

[sub_resource type="${type}" id="${type}_1"]
${properties}

[node name="Root" type="Node3D"]
`;
}

describe('CurveTexture validators', () => {
  it('accepts a width inside the setter range', () => {
    expectNoDiagnostic(sceneWith('CurveTexture', 'width = 64'), { prop: 'width' });
  });

  it('errors on a width below 32, which the setter refuses under its hint (edge case)', () => {
    expectDiagnostic(sceneWith('CurveTexture', 'width = 16'), { prop: 'width', severity: 'error' });
  });

  it('errors on a texture mode past Red, which the setter refuses (error case)', () => {
    expectDiagnostic(sceneWith('CurveTexture', 'texture_mode = 2'), {
      prop: 'texture_mode',
      severity: 'error',
    });
  });
});

describe('CurveXYZTexture validators', () => {
  it('errors on a width past 4096, which the setter refuses', () => {
    expectDiagnostic(sceneWith('CurveXYZTexture', 'width = 8192'), { prop: 'width', severity: 'error' });
  });

  it('errors on a curve that is no resource reference', () => {
    expectDiagnostic(sceneWith('CurveXYZTexture', 'curve_y = 3'), { prop: 'curve_y', severity: 'error' });
  });
});
