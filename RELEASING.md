# Releasing

A tag `<package>-v<major>.<minor>.<patch>` on `main` releases one package through
`.github/workflows/release.yml`. `RELEASE_TARGETS` in `scripts/ci/releaseVersion.mjs` lists the
packages: `vscode`, `linter`, `lsp`, `tscn`, `renderer` and `shaders`.

`shaders` is `@textscene/three-godot-shaders`. Its first tag is `shaders-v0.1.0`. Its peer range
is one three.js minor, and each three.js upgrade is a new minor of the package (ADR-0072).

## Publish a package to npm for the first time

The `npm` job publishes through npm's trusted publishing, which a package name must have before
its first tag. npm sets a trusted publisher only on a package that exists, so the first version
goes out by hand. npm refuses a `0.0.0` prerelease such as `0.0.0-stage` with a 403.

1. Set the first version in the package directory, for example `npm pkg set version=0.1.0`.
2. Run `pnpm --filter <package name> build`.
3. Run `pnpm pack` in the package directory. Only `pnpm pack` rewrites the `catalog:` and
   `workspace:` specifiers.
4. Run `npm publish <tarball> --access public` from a machine signed in to npm.
5. Restore the version with `git checkout <package directory>/package.json`.
6. Add a trusted publisher to the package: `npm trust github <package name> --file release.yml
   --repository Vortiago/textscene-inspector --environment release --allow-publish`.
7. Add the tag pattern `<tag prefix>-v*` to the deployment branches and tags of the `release`
   environment. Without it, the environment refuses the tag's publish job.
8. Tag the next version as in "Tag a release". The release workflow skips a version that npm
   already holds, so only this tag shows that the trusted publisher works.

## Check a release before the tag

1. Set the version in the package directory with `npm pkg set version=<version>`.
2. Run `pnpm --filter <package name> build`.
3. Run `pnpm pack --dry-run` in the package directory, and read the file list.
4. Run `node scripts/ci/releaseVersion.mjs <tag>` to check the tag.
5. Restore the version with `git checkout <package directory>/package.json`.

## Tag a release

1. Find the commits since the package's previous tag that touch it or a workspace package it
   bundles. `releasedPackageDirs` in `scripts/workspace.mjs` reads those from the manifests.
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
