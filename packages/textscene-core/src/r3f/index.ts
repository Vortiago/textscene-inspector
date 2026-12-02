// Every node-type component registers itself on first import.
import './nodes/index.js';

// The view's parse pipeline, so a host makes the same renderability decision the view makes.
export { parseTscnContent } from '../scene/parseScene.js';
