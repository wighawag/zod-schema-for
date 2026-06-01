---
'zod-schema-for': patch
---

Ship `README.md` and `LICENSE` in the published package.

The package is published from `packages/zod-schema-for`, so the repo-root
`README.md` and `LICENSE` are now copied into the package at pack time (via
`prepack`, removed again by `postpack`) and included in the npm tarball.
