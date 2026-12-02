// Every node-type component registers itself on first import.
import './nodes/index.js';

// The shell's parse pipeline, so a host makes the same renderability decision the shell makes.
export { parseTscnContent } from '../scene/parseScene.js';
