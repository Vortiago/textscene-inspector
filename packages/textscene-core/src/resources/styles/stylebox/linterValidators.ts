// Registers the Resource tier this chain terminates at, so `resource_name` and
// its siblings still resolve when this module is loaded on its own.
import '../../resource/linterValidators.js';
import { registerPropertyFacts } from '../../../godot/classdb/propertyDescriptor.js';
import { validatorRegistry } from '../../../linter/ValidatorRegistry.js';
import { v } from '../../../linter/validators/index.js';

/** Hint tier: `style_box.cpp:51` guards the side alone. -1 means the style's own margin (`:81`). */
const contentMargin = (name: string, cite: string) =>
  v.float(name, { min: -1, max: 2048, hinted: { min: cite, max: cite } });

validatorRegistry.registerAll('StyleBox', {
  content_margin_left: contentMargin('content_margin_left', 'style_box.cpp:130'),
  content_margin_top: contentMargin('content_margin_top', 'style_box.cpp:131'),
  content_margin_right: contentMargin('content_margin_right', 'style_box.cpp:132'),
  content_margin_bottom: contentMargin('content_margin_bottom', 'style_box.cpp:133'),
});

registerPropertyFacts('StyleBoxTexture', {
  axis_stretch_horizontal: { setter: { cite: 'style_box_texture.cpp:130' } },
  axis_stretch_vertical: { setter: { cite: 'style_box_texture.cpp:140' } },
});
