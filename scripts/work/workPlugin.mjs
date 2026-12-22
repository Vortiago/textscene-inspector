import { pluginVersion } from '../pluginVersion.mjs';
import { nestedLoopRule } from './nestedLoop.mjs';
import { nestedScanRule } from './nestedScan.mjs';

const RULE_FILES = ['workPlugin.mjs', 'repeats.mjs', 'nestedLoop.mjs', 'nestedScan.mjs'];

export const workPlugin = {
  meta: {
    name: 'work',
    version: pluginVersion(...RULE_FILES.map((file) => new URL(file, import.meta.url))),
  },
  rules: { 'no-nested-scan': nestedScanRule, 'nested-loop-spends-work': nestedLoopRule },
};
