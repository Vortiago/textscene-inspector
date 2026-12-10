# Releasing

A tag `<package>-v<major>.<minor>.<patch>` on `main` releases one package through
`.github/workflows/release.yml`. `RELEASE_TARGETS` in `scripts/ci/releaseVersion.mjs` lists the
packages: `vscode`, `linter`, `lsp`, `tscn`, `renderer` and `shaders`.

`shaders` is `@textscene/three-godot-shaders`. Its first tag is `shaders-v0.1.0`. Its peer range
is one three.js minor, and each three.js upgrade is a new minor of the package (ADR-0072).

## Publish a package to npm for the first time

The `npm` job publishes through npm's trusted publishing, which a package name must have before
its first tag. npm sets a trusted publisher only on a package that exists.

1. Set the version in the package directory with `npm pkg set version=0.0.0-stage`.
2. Run `pnpm --filter <package name> build`.
3. Run `pnpm pack` in the package directory. Only `pnpm pack` rewrites the `catalog:` and
   `workspace:` specifiers.
4. Run `npm publish <tarball> --tag stage` from a machine signed in to npm. npm refuses a
   prerelease without `--tag`.
5. Restore the version with `git checkout <package directory>/package.json`.
6. On npmjs.com, add a trusted publisher to the package: this repository, the workflow
   `release.yml` and the environment `release`.
7. Tag the first version as in "Tag a release".

## Check a release before the tag

1. Set the version in the package directory with `npm pkg set version=<version>`.
2. Run `pnpm --filter <package name> build`.
3. Run `pnpm pack --dry-run` in the package directory, and read the file list.
4. Run `node scripts/ci/releaseVersion.mjs <tag>` to check the tag.
5. Restore the version with `git checkout <package directory>/package.json`.

## Tag a release

1. Find the commits since the package's previous tag that touch it or a directory in its
   `inputs` in `RELEASE_TARGETS`.
2. Pick the version from them. A breaking change bumps the major, a `feat` the minor, and
   anything else the patch.
3. Tag `origin/main` and push the tag.

Push one tag in each `git push`. GitHub starts no workflow for a push that carries more than
three tags.

```bash
git fetch origin --tags
for t in vscode-v1.2.3 linter-v2.3.0; do git tag "$t" origin/main && git push origin "$t"; done
```

## Release notes

`scripts/ci/releaseNotes.mjs` writes the notes from the `feat`, `fix` and `perf` commits and the
breaking changes since the previous tag. It leaves out the tooling scopes (`ci`, `devcontainer`,
`githooks`, `lint`, `visual`).

An annotated tag puts its message above that list:

```bash
git tag -a vscode-v1.2.3 -m "Scene Tree view" -m "The tree follows the active preview." origin/main
```

The `release-vscode` job writes the extension's `CHANGELOG.md` from every `vscode-v` tag before
it packages the `.vsix`. The `CHANGELOG.md` in the repository is a stub. Commit no generated one.
