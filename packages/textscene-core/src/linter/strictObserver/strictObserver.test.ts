import { describe, expect, it } from 'vitest';
import { strictObserver } from './strictObserver.js';
import { TscnParserCore } from '../../parser/TscnParserCore.js';
import '../index.js';

/** Scans `content` with the observer and no nodes built, and returns what it collected. */
function observe(content: string) {
  const collected = strictObserver();
  new TscnParserCore().parse(content, () => null, collected.observer);
  return collected;
}

describe('strictObserver', () => {
  it('collects nothing from a well-formed scene', () => {
    expect(
      observe('[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\nvisible = true\n').errors
    ).toEqual([]);
  });

  it('stamps a property refusal with its section owner', () => {
    const [error] = observe(
      '[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\nvisible = "yes"\n'
    ).errors;
    expect(error).toMatchObject({ line: 4, nodeName: 'Root', nodeType: 'Node3D' });
  });

  it('gives a malformed heading no owner from the section before it', () => {
    const { errors } = observe(
      '[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n\n[node name="Bad"\n'
    );
    expect(errors).toEqual([expect.objectContaining({ code: 'INVALID_HEADING_FORMAT' })]);
    expect(errors[0]).not.toHaveProperty('nodeName');
  });

  it('stamps a malformed property line with its section owner, after the error fields', () => {
    const [error] = observe(
      '[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\nnot a property\n'
    ).errors;
    expect(Object.keys(error!)).toEqual([
      'severity',
      'message',
      'line',
      'column',
      'code',
      'nodeName',
      'nodeType',
    ]);
  });

  it('orders the fields of a heading refusal as the error fields, then the owner', () => {
    const [error] = observe('[gd_scene format=3]\n\n[node type="Node3D"]\n').errors;
    expect(error!.code).toBe('MISSING_NODE_NAME');
    expect(Object.keys(error!)).toEqual([
      'severity',
      'message',
      'line',
      'column',
      'code',
      'nodeName',
      'nodeType',
    ]);
  });

  it('puts the owner after the validator fields of a property refusal', () => {
    const [error] = observe(
      '[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\nvisible = "yes"\n'
    ).errors;
    expect(Object.keys(error!).slice(-2)).toEqual(['nodeName', 'nodeType']);
  });

  it('reports a heading refusal once when an empty key reads the heading again', () => {
    const { errors } = observe(
      '[gd_scene format=3]\n\n[node name="Root" type="Node2D"]\n\n[node type="Node2D" parent="."]\n= 1\n'
    );
    expect(errors.map(({ code, line }) => [code, line])).toEqual([['MISSING_NODE_NAME', 5]]);
  });

  it('collects the heading reads', () => {
    const { headingReads } = observe(
      '[gd_scene format=3]\n\n[node name="Root" type="Node"]\n\n' +
        '[connection signal="ready" from="." to="." method="go" binds=[1]]\n'
    );
    expect(headingReads).toEqual({
      connections: [
        {
          line: 5,
          column: 1,
          signal: 'ready',
          from: '.',
          to: '.',
          method: 'go',
          binds: '[1]',
          fromIdTrail: undefined,
          toIdTrail: undefined,
        },
      ],
      pathlessEditables: [],
    });
  });
});
