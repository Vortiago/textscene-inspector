import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { ShaderGlobalsOverride } from './Component';
import { parseShaderGlobalsOverride } from './parser';
import './index';
import './index.r3f';

describe('ShaderGlobalsOverride registration', () => {
  it('registers its own parse, which keeps the params', () => {
    expect(nodeRegistry.getRegistration('ShaderGlobalsOverride')!.parser).toBe(parseShaderGlobalsOverride);
  });

  it('registers its own component, which drives the globals and draws nothing', () => {
    expect(nodeComponentRegistry.get('ShaderGlobalsOverride')).toBe(ShaderGlobalsOverride);
    expect(nodeComponentRegistry.renderIntentOf('ShaderGlobalsOverride')).toBe('transform-only');
  });
});
