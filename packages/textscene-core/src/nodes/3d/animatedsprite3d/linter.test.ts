/**
 * Tests for AnimatedSprite3D's semantic rule. They call the registered rule with a hand-built
 * `RuleContext`, not through `Linter`, whose testkit imports the barrel of every node type. This
 * is the isolation `linterParser.test.ts` gets from `validatorRegistry.findValidator`.
 */

import { describe, expect, it } from 'vitest';
import { ruleRegistry } from '../../../linter/RuleRegistry';
import type { RuleContext } from '../../../linter/types';
import type { RawNode, RawScene } from '../../../parser/types';
import { danglingResourceDiagnostics } from '../../../linter/danglingResources';
import './linterParser';
import './linter';
import { errorsOf, reportsOf } from '../../../linter/testing/tierLists';
import { INSTANTIABLE_SCENE } from '../../../parser/sceneDefaults.testkit';

const RULE_NAME = 'valid-animatedsprite3d-properties';

/**
 * A minimal RuleContext for one AnimatedSprite3D node. `declared` lists the SubResource ids the
 * scene holds, which the generic dangling-resource pass resolves `sprite_frames` against.
 */
function context(rawProperties: Record<string, string>, declared: string[] = ['frames_1']): RuleContext {
  const node: RawNode = {
    rawProperties,
    name: 'MyAnimatedSprite3D',
    type: 'AnimatedSprite3D',
    children: [],
  };
  const scene: RawScene = {
    ...INSTANTIABLE_SCENE,
    nodes: [node],
    externalResources: [],
    internalResources: declared.map((id) => ({ id, type: 'SpriteFrames', data: {} })),
  };
  return { scene, node };
}

/** Run AnimatedSprite3D's registered rule against a raw property bag. */
function lint(properties: Record<string, string>, declared?: string[]) {
  const rule = ruleRegistry.getRule(RULE_NAME);
  expect(rule, `rule '${RULE_NAME}' is not registered`).toBeDefined();
  return rule!.check(context(properties, declared));
}

describe('AnimatedSprite3D semantic rule', () => {
  it('registers under the applicable node type', () => {
    const rule = ruleRegistry.getRule(RULE_NAME);
    expect(rule?.meta.applicableNodeTypes).toEqual(['AnimatedSprite3D']);
  });

  describe('requires-spriteframes', () => {
    it('warns when sprite_frames is absent', () => {
      const diagnostics = lint({});
      expect(reportsOf(diagnostics, 'animatedsprite3d-requires-spriteframes', 'warning')).not.toHaveLength(0);
    });

    it('stays quiet when sprite_frames is set', () => {
      const diagnostics = lint({ sprite_frames: 'SubResource("frames_1")' });
      expect(diagnostics.some((d) => d.ruleName === 'animatedsprite3d-requires-spriteframes')).toBe(false);
    });
  });

  describe('dangling sprite_frames', () => {
    // Not this rule's arm: `danglingResources.ts` resolves every registered
    // resource slot, and `sprite_frames` is one (linterParser.ts). The scene is
    // hand-built, so no scan recorded its lines.
    const dangling = (declared: string[]) =>
      danglingResourceDiagnostics(
        context({ sprite_frames: 'SubResource("frames_1")' }, declared).scene,
        new Map()
      );

    it('errors when the reference names an id the file never declares', () => {
      expect(reportsOf(dangling([]), 'dangling-resource-reference', 'error')).not.toHaveLength(0);
    });

    it('stays quiet when the scene declares it', () => {
      expect(dangling(['frames_1'])).toEqual([]);
    });
  });

  describe('animation-no-spriteframes', () => {
    it('errors when animation is set without sprite_frames, since Godot clears it', () => {
      const diagnostics = lint({ animation: '&"walk"' });
      expect(reportsOf(diagnostics, 'animatedsprite3d-animation-no-spriteframes', 'error')).not.toHaveLength(
        0
      );
    });

    // Godot writes a StringName with an `&` prefix, so the raw text is not the name.
    // `literalText` strips the prefix, as the condition beside it does.
    it('names the animation as Godot holds it, not as the literal is spelled', () => {
      const found = lint({ animation: '&"run"' }).find(
        (d) => d.ruleName === 'animatedsprite3d-animation-no-spriteframes'
      );
      expect(found?.message).toContain(`'animation' is set to "run"`);
      expect(found?.message).not.toContain('&');
    });

    it('stays quiet when sprite_frames stands above animation', () => {
      const diagnostics = lint({ sprite_frames: 'SubResource("frames_1")', animation: '&"walk"' });
      expect(diagnostics.some((d) => d.ruleName === 'animatedsprite3d-animation-no-spriteframes')).toBe(
        false
      );
    });

    // `set_animation` returns at sprite_3d.cpp:1432-1434 when the name equals the one
    // already held, and sprite_3d.h:234 seeds it with SceneStringName(default_), so this
    // scene never reaches the clearing branch the rule reports. Both spellings of the
    // literal, since Godot writes a StringName with an `&` prefix.
    it.each(['&"default"', '"default"'])(
      'stays silent on animation %s without sprite_frames, which Godot accepts',
      (animation) => {
        const diagnostics = lint({ animation });
        expect(
          diagnostics.filter((d) => d.ruleName === 'animatedsprite3d-animation-no-spriteframes')
        ).toHaveLength(0);
        expect(errorsOf(diagnostics)).toHaveLength(0);
      }
    );
  });

  // Godot 4.6.3 loads each of these bodies on the default animation and frame 0.
  describe('a write above sprite_frames', () => {
    const FRAMES = { sprite_frames: 'SubResource("frames_1")' };
    const errors = (properties: Record<string, string>) =>
      errorsOf(lint(properties)).map(({ ruleName }) => ruleName);

    it('errors on the animation and the frame it loses', () => {
      expect(errors({ animation: '&"walk"', frame: '2', ...FRAMES })).toEqual([
        'animatedsprite3d-animation-no-spriteframes',
        'animatedsprite3d-frame-no-spriteframes',
      ]);
    });

    it('takes the same values below sprite_frames', () => {
      expect(errors({ ...FRAMES, animation: '&"walk"', frame: '2' })).toEqual([]);
    });
  });

  it('errors on a frame past the last frame, where Godot 4.6.3 keeps the last one', () => {
    const diagnostics = lint({ sprite_frames: 'SubResource("frames_1")', frame: '2' });
    expect(errorsOf(diagnostics)).toEqual([
      expect.objectContaining({
        ruleName: 'animatedsprite3d-frame-past-end',
        message: expect.stringContaining('"default" has 0 frame(s), so the node loads with frame 0'),
      }),
    ]);
  });

  it('errors on a frame above the animation that resets it', () => {
    const diagnostics = lint({
      sprite_frames: 'SubResource("frames_1")',
      frame: '2',
      animation: '&"walk"',
    });
    expect(errorsOf(diagnostics).map((d) => d.ruleName)).toEqual(['animatedsprite3d-frame-reset']);
  });

  describe('frame-no-spriteframes', () => {
    const frameErrors = (properties: Record<string, string>) =>
      reportsOf(lint(properties), 'animatedsprite3d-frame-no-spriteframes', 'error');

    it('errors on a frame above 0 without sprite_frames, which Godot drops', () => {
      expect(frameErrors({ frame: '2' })).toEqual([
        expect.objectContaining({ message: expect.stringContaining('the node loads on frame 0') }),
      ]);
    });

    it('stays silent on frame 0, the value the node already holds', () => {
      expect(frameErrors({ frame: '0' })).toEqual([]);
    });

    it('leaves a negative frame to the validator', () => {
      expect(frameErrors({ frame: '-1' })).toEqual([]);
    });
  });

  it('produces zero diagnostics for a fully-configured node', () => {
    expect(
      lint({
        sprite_frames: 'SubResource("frames_1")',
        animation: '&"walk"',
        autoplay: '"walk"',
        frame: '1',
        frame_progress: '0.5',
        speed_scale: '1.5',
      })
    ).toEqual([]);
  });
});
