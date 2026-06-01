import {defineConfig} from 'vitest/config';

export default defineConfig({
	test: {
		// Type-level assertions (`@ts-expect-error`, `AssertEqual`) are validated
		// when run with `--typecheck` (see the `test` script). This makes the
		// type-level expectations a hard failure in `pnpm test` and CI.
		typecheck: {
			enabled: true,
			include: ['test/**/*.test.ts'],
			tsconfig: './tsconfig.test.json',
		},
	},
});
