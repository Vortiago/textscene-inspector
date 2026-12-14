import { resolve } from 'node:path';
import { saturationArg } from '../godot-ref/oursGpuTime.mjs';
import { findRepoRoot, REPO_ROOT } from '../repoRoot.mjs';

// One edit draw plus seven subsequent draws for uploads deferred by the renderer.
const DEFAULT_FRAMES = 8;

function take(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args.splice(index, 2)[1];
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  if (args.includes(flag)) throw new Error(`Repeated ${flag}`);
  return value;
}

function frameCount(args) {
  const frames = Number(take(args, '--frames') ?? DEFAULT_FRAMES);
  if (!Number.isSafeInteger(frames) || frames < 2) throw new Error('--frames needs an integer of at least 2');
  return frames;
}

export function parseLightOptions(argv) {
  const args = [...argv];
  const output = take(args, '--out');
  const warmupArg = take(args, '--warmup');
  const warmup = Number(warmupArg);
  if (warmupArg !== null) {
    if (args.includes('--webgl') || args.includes('--shadows'))
      throw new Error('--warmup applies to CPU light workloads only');
    if (!Number.isSafeInteger(warmup) || warmup <= 0) throw new Error('--warmup needs a positive integer');
  }
  const allocations = args.includes('--allocations');
  if (allocations) {
    if (args.includes('--webgl') || args.includes('--shadows'))
      throw new Error('--allocations samples CPU light workloads only');
    args.splice(args.indexOf('--allocations'), 1);
  }
  if (args[0] === '--webgl') {
    const frames = frameCount(args);
    return { output, frames, webgl: args.slice(1) };
  }
  const source = take(args, '--source');
  const shadows = args[0] === '--shadows';
  if (shadows) args.shift();
  const godot = shadows && args[0] === '--godot';
  if (godot) args.shift();
  const eachCaster = godot && args[0] === '--each-caster';
  if (eachCaster) args.shift();
  let shadowDraws;
  if (godot && args[0] === '--webgl') {
    if (source) throw new Error('--webgl renders this checkout only, omit --source');
    args.shift();
    const frames = frameCount(args);
    const hostGpu = args[0] === '--host-gpu';
    if (hostGpu) args.shift();
    shadowDraws = { frames, hostGpu };
    if (hostGpu && args[0] === '--saturate') {
      args.shift();
      shadowDraws.saturate = saturationArg(args[0]);
      if (shadowDraws.saturate !== true) args.shift();
    }
  }
  if (args.length)
    throw new Error(
      'Usage: pnpm perf:lights [--out <report.json>] [[--source <checkout>] [[--allocations] [--warmup <n>] | --shadows [--godot [--each-caster] [--webgl [--host-gpu [--saturate [count]]] [--frames <n>]]]] | --webgl [--frames <n>] [<scene> (--set | --set-same-pixels) <path>:<property>=<value> ...]]'
    );
  const root = source ? resolve(source) : REPO_ROOT;
  if (findRepoRoot(root) !== root) throw new Error(`Expected a checkout root at ${root}`);
  if (shadowDraws) return { output, root, shadows, godot, eachCaster, shadowDraws };
  if (shadows) return { output, root, shadows, godot, eachCaster };
  return { output, root, ...(allocations && { allocations }), ...(warmupArg !== null && { warmup }) };
}
