import { nestedLoopRule } from './nestedLoop.mjs';
import { nestedScanRule } from './nestedScan.mjs';

export const workPlugin = {
  rules: { 'no-nested-scan': nestedScanRule, 'nested-loop-spends-work': nestedLoopRule },
};
