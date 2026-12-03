import { defineConfig } from 'vite';

// `base` keeps every path relative, so the built game runs from any folder.
export default defineConfig({ base: './', build: { target: 'es2022' } });
