# zod-schema-for

## 0.1.1

### Patch Changes

- 62feca9: Ship `README.md` and `LICENSE` in the published package.

  The package is published from `packages/zod-schema-for`, so the repo-root
  `README.md` and `LICENSE` are now copied into the package at pack time (via
  `prepack`, removed again by `postpack`) and included in the npm tarball.

## 0.1.0

### Minor Changes

- 657086a: Initial release.

  Tiny, zero-dependency, Zod 4, transform-aware helper that pins a Zod schema's
  INPUT and OUTPUT types to hand-written canonical TypeScript types with EXACT
  identity — catching extra keys and narrowing that a bare `z.ZodType<...>`
  annotation silently allows.

### Patch Changes

- first version
