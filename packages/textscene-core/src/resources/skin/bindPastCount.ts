import { SKIN_BINDS } from '../../godot/classdb/handRolledFamilies.js';
import { droppedWriteRule } from '../../linter/droppedWrites.js';
import { resourceRuleRegistry } from '../../linter/ResourceRuleRegistry.js';

resourceRuleRegistry.register(
  droppedWriteRule(
    {
      family: SKIN_BINDS,
      noun: 'bind',
      refusal: `Each bind setter opens with ERR_FAIL_INDEX(p_index, bind_count) (${SKIN_BINDS.outOfBounds.at})`,
    },
    'skin-bind-index-out-of-range'
  )
);
