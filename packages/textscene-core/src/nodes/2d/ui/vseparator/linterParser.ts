// Control directly, not through Separator, which registers nothing. The NODE_BASE_TYPES
// base-walk resolves `VSeparator -> Separator -> Control` by table lookup, not by import graph,
// so every Control, CanvasItem, Node and `theme_override_*` key arrives either way.
import '../control/linterParser.js';
import { validatorRegistry } from '../../../../linter/ValidatorRegistry.js';

/** Empty, as no property serialises the protected `orientation`. */
// separator.h:43, separator.cpp:75-77
validatorRegistry.registerAll('VSeparator', {});
