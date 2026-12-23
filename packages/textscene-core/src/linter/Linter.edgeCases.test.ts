import { describe, it, expect, beforeEach } from 'vitest';
import { Linter } from './Linter.js';
import { ruleRegistry } from './RuleRegistry.js';
import type { LintRule } from './types.js';

describe('Linter', () => {
  let linter: Linter;

  beforeEach(() => {
    linter = new Linter();
  });

  describe('Edge Cases', () => {
    it.each(['', '; Just comments\n; Nothing else\n'])('reports one error for tagless text %j', (content) => {
      const diagnostics = linter.lint(content);

      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]).toMatchObject({
        message: 'Invalid file header: the file ends before it',
        location: { line: 1, column: 1 },
      });
      expect(diagnostics[0]).toBeAtTier('error');
    });

    it.each([
      ['gd_scene', 1, '[gd_scene format=3]\n; the end\n'],
      [
        'ext_resource',
        3,
        '[gd_scene format=3]\n\n  [ext_resource type="Texture2D" path="res://icon.png" id="1"]\n',
      ],
      [
        'sub_resource',
        3,
        '[gd_scene format=3]\n\n  [sub_resource type="BoxMesh" id="1"]\nsize = Vector3(1, 1, 1)\n',
      ],
    ])('reports one error at a [%s] heading that ends the file', (type, line, content) => {
      const diagnostics = linter.lint(content);

      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]).toMatchObject({
        message: `Godot reads another heading after [${type}] and stops at the end of the file`,
        location: { line, column: content.split('\n')[line - 1]!.indexOf('[') + 1 },
      });
      expect(diagnostics[0]).toBeAtTier('error');
    });

    it.each([
      '[gd_scene format=3]\n[node name="Root" type="Node3D"]',
      '[gd_resource type="Resource" format=3]\n[resource]',
    ])('reports nothing for %j, whose last heading Godot accepts at the end of the file', (content) => {
      expect(linter.lint(content)).toEqual([]);
    });

    it('reports only the header refusal of a header that ends the file', () => {
      const messages = linter.lint('[gd_scene format=5]\n').map(({ message }) => message);

      expect(messages).toEqual(['Invalid file header: Saved with newer format version']);
    });

    it('should handle rules that return empty diagnostic arrays', () => {
      const testRule: LintRule = {
        meta: {
          name: 'test-empty-rule',
          description: 'Returns no diagnostics',
          category: 'validation',
        },
        check: () => [],
      };

      ruleRegistry.register(testRule);

      const content = `[gd_scene load_steps=1 format=3]

[node name="Root" type="Node3D"]
`;

      const diagnostics = linter.lint(content);

      expect(diagnostics).toHaveLength(0);

      // Cleanup
      ruleRegistry['rules'].delete('test-empty-rule');
    });

    it('should handle rules that return multiple diagnostics', () => {
      const testRule: LintRule = {
        meta: {
          name: 'test-multi-diagnostic-rule',
          description: 'Returns multiple diagnostics',
          category: 'validation',
        },
        check: (context) => [
          {
            severity: 'error',
            message: 'Error 1',
            nodeName: context.node.name,
            nodeType: context.node.type,
            ruleName: 'test-multi-diagnostic-rule',
          },
          {
            severity: 'warning',
            message: 'Warning 1',
            nodeName: context.node.name,
            nodeType: context.node.type,
            ruleName: 'test-multi-diagnostic-rule',
          },
        ],
      };

      ruleRegistry.register(testRule);

      const content = `[gd_scene load_steps=1 format=3]

[node name="Root" type="Node3D"]
`;

      const diagnostics = linter.lint(content);

      const ruleDiagnostics = diagnostics.filter((d) => d.ruleName === 'test-multi-diagnostic-rule');
      expect(ruleDiagnostics).toHaveLength(2);

      // Cleanup
      ruleRegistry['rules'].delete('test-multi-diagnostic-rule');
    });
  });
});
