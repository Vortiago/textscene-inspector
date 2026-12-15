/** The compute worker's bundled script, which `workers/bundler/` embeds. */
declare module 'virtual:compute-worker-source' {
  const source: string;
  export default source;
}
