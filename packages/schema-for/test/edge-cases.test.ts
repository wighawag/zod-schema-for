// "Exact identity" is the well-known `Equals` trick, and TypeScript has no
// built-in type-equality operator, so a few cases are implementation-defined.
// This file LOCKS the verified edge behavior (TS 5.9.3, Zod 4.4.3) so it can't
// silently change across TS/Zod upgrades. `@ts-expect-error` marks the lines we
// EXPECT to error.
//
// IMPORTANT distinction:
//   - FALSE ALARM = a correct schema is rejected (compile error). Annoying, SAFE.
//   - FALSE PASS  = a wrong schema is accepted. Dangerous. (schemaFor has none here.)
//
// Runs via `vitest --typecheck` (wired into `pnpm test`).
import {describe, it} from 'vitest';
import {z} from 'zod';
import {schemaFor} from '../src/index.js';

describe('schemaFor edge cases (exact-identity quirks)', () => {
	it('intersection canonical type vs flat schema -> FALSE ALARM (rejected; flatten to fix)', () => {
		type WithMeta = {id: string} & {createdAt: number};
		const meta = schemaFor<WithMeta>()(
			// @ts-expect-error false alarm: `A & B` is not identical to a flat object via the Equals trick
			z.object({id: z.string(), createdAt: z.number()}),
		);
		void meta;

		// The fix: flatten the canonical type -> no error.
		type WithMetaFlat = {id: string; createdAt: number};
		const metaFlat = schemaFor<WithMetaFlat>()(
			z.object({id: z.string(), createdAt: z.number()}),
		);
		void metaFlat;
	});

	it('union-of-objects canonical vs object-of-union schema -> FALSE ALARM (rejected; align shapes)', () => {
		type UnionOfObjects = {a: string} | {a: number};
		const uoo = schemaFor<UnionOfObjects>()(
			// @ts-expect-error false alarm: {a: string} | {a: number} != {a: string | number}
			z.object({a: z.union([z.string(), z.number()])}),
		);
		void uoo;
	});

	it('readonly canonical type vs (always-mutable) Zod schema -> correctly REJECTED (a strength)', () => {
		type Immutable = {readonly id: string; value: number};
		const immut = schemaFor<Immutable>()(
			// @ts-expect-error correct: Zod has no `readonly`, so it cannot pin a readonly type
			z.object({id: z.string(), value: z.number()}),
		);
		void immut;

		// Without `readonly` it matches cleanly.
		type Mutable = {id: string; value: number};
		const mut = schemaFor<Mutable>()(
			z.object({id: z.string(), value: z.number()}),
		);
		void mut;
	});

	it('optional key with z.string().optional() -> FINE without exactOptionalPropertyTypes (this project default)', () => {
		// NOTE: under `exactOptionalPropertyTypes` on TypeScript < 6.0 this is a
		// known FALSE PASS (TS #61547, fixed in TS 6.0): Zod infers
		// `{name?: string | undefined}` while the canonical type is `{name?: string}`,
		// and the `Equals` trick wrongly treats them as equal. This project does
		// NOT enable `exactOptionalPropertyTypes`, so the types are genuinely equal
		// here and this correctly compiles. See README "Caveats".
		type WithOptional = {name?: string};
		const opt = schemaFor<WithOptional>()(
			z.object({name: z.string().optional()}),
		);
		void opt;
	});

	it('z.any() / z.unknown() vs a concrete canonical type -> correctly REJECTED (no false pass)', () => {
		// The classic `Equals`-trick weakness is that `any` equals everything.
		// Here it does NOT cause a false pass: the bidirectional identity check
		// means `any` on the schema side is not identical to a concrete `number`.
		type WantNumber = {a: number};
		const anyProbe = schemaFor<WantNumber>()(
			// @ts-expect-error correct: z.any() output is `any`, not the concrete `number`
			z.object({a: z.any()}),
		);
		void anyProbe;

		const unknownProbe = schemaFor<WantNumber>()(
			// @ts-expect-error correct: z.unknown() output is `unknown`, not `number`
			z.object({a: z.unknown()}),
		);
		void unknownProbe;
	});
});
