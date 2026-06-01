// Does `const s: z.ZodType<Out>` (assignability annotation) give the SAME safety
// as the EXACT identity check that `schemaFor` / `AssertEqual` uses? We probe the
// classic gaps: extra key, missing key, wrong type, and the widen/narrow cases.
// `@ts-expect-error` marks the places we EXPECT a compile error; if an
// expectation is wrong, the typecheck fails loudly.
//
// The key result: the bare `z.ZodType<...>` annotation FALSE-PASSES extra keys
// and narrowed values (because it only checks assignability) — exactly the gap
// `schemaFor` closes with exact identity.
//
// Runs via `vitest --typecheck` (wired into `pnpm test`).
import {describe, it} from 'vitest';
import {z} from 'zod';
import type {AssertEqual} from '../src/index.js';

type Canonical = {a: string; b: number};

describe('annotation (assignability) vs exact identity', () => {
	it('(1) MISSING key -> both error', () => {
		// @ts-expect-error annotation: missing `b`
		const annMissing: z.ZodType<Canonical> = z.object({a: z.string()});
		void annMissing;

		const sMissing = z.object({a: z.string()});
		// @ts-expect-error exact: missing `b`
		const _mMissing: AssertEqual<z.infer<typeof sMissing>, Canonical> = true;
		void _mMissing;
	});

	it('(2) WRONG value type -> both error', () => {
		// @ts-expect-error annotation: b is string not number
		const annWrong: z.ZodType<Canonical> = z.object({
			a: z.string(),
			b: z.string(),
		});
		void annWrong;

		const sWrong = z.object({a: z.string(), b: z.string()});
		// @ts-expect-error exact: b wrong type
		const _mWrong: AssertEqual<z.infer<typeof sWrong>, Canonical> = true;
		void _mWrong;
	});

	it('(3) EXTRA key -> exact errors; annotation FALSE-PASSES', () => {
		const sExtra = z.object({a: z.string(), b: z.number(), c: z.boolean()});

		// exact: extra key -> exact identity fails -> ERROR expected
		// @ts-expect-error exact-check catches the extra key `c`
		const _mExtra: AssertEqual<z.infer<typeof sExtra>, Canonical> = true;
		void _mExtra;

		// annotation: VERIFIED FALSE PASS — `z.ZodType<Canonical>` checks
		// ASSIGNABILITY, and an object with an extra key IS assignable, so the
		// extra key is ALLOWED. (No @ts-expect-error: this compiles cleanly,
		// which is the gap vs the exact check.)
		const annExtra: z.ZodType<Canonical> = sExtra;
		void annExtra;
	});

	it('(4) WIDER value type (string | number vs string) -> both error', () => {
		const sWider = z.object({
			a: z.union([z.string(), z.number()]),
			b: z.number(),
		});

		// exact: not identical -> ERROR expected
		// @ts-expect-error exact-check catches the widened `a`
		const _mWider: AssertEqual<z.infer<typeof sWider>, Canonical> = true;
		void _mWider;

		// annotation: schema output { a: string|number } assignable to { a: string }? NO.
		// @ts-expect-error annotation should catch widened `a` (not assignable)
		const annWider: z.ZodType<Canonical> = sWider;
		void annWider;
	});

	it('(5) NARROWER value type (literal vs string) -> exact errors; annotation FALSE-PASSES', () => {
		const sNarrower = z.object({a: z.literal('x'), b: z.number()});

		// exact: "x" != string -> ERROR expected
		// @ts-expect-error exact-check catches the narrowed `a`
		const _mNarrower: AssertEqual<z.infer<typeof sNarrower>, Canonical> = true;
		void _mNarrower;

		// annotation: VERIFIED FALSE PASS — a literal `"x"` IS assignable to
		// `string`, so the narrowed schema is accepted even though it's not
		// identical to Canonical. (the exact check catches this; the annotation
		// does not.)
		const annNarrower: z.ZodType<Canonical> = sNarrower;
		void annNarrower;
	});
});
