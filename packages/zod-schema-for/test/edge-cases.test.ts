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

	it('zod-side intersection (.and) vs flat canonical -> FALSE ALARM (mirror of canonical-side intersection)', () => {
		type FlatAB = {a: number; b: string};
		const interFalseAlarm = schemaFor<FlatAB>()(
			// @ts-expect-error false alarm: z.and() infers `{a} & {b}`, not flat `{a; b}`
			z.object({a: z.number()}).and(z.object({b: z.string()})),
		);
		void interFalseAlarm;

		// The fix: pin against the intersection shape (or use a single z.object).
		const interFix = schemaFor<{a: number} & {b: string}>()(
			z.object({a: z.number()}).and(z.object({b: z.string()})),
		);
		void interFix;
	});

	it('nested object identity recurses -> extra/wrong nested key correctly REJECTED', () => {
		type Nested = {user: {id: string; name: string}};
		const nestedGood = schemaFor<Nested>()(
			z.object({user: z.object({id: z.string(), name: z.string()})}),
		);
		void nestedGood;

		const nestedExtra = schemaFor<Nested>()(
			// @ts-expect-error correct: extra key `x` in the nested object
			z.object({
				user: z.object({id: z.string(), name: z.string(), x: z.boolean()}),
			}),
		);
		void nestedExtra;
	});

	it('tuple vs array are distinct -> correctly REJECTED', () => {
		type Tup = {pair: [string, number]};
		const tupGood = schemaFor<Tup>()(
			z.object({pair: z.tuple([z.string(), z.number()])}),
		);
		void tupGood;

		const tupAsArr = schemaFor<Tup>()(
			// @ts-expect-error correct: `string[]` is not the tuple `[string, number]`
			z.object({pair: z.array(z.string())}),
		);
		void tupAsArr;
	});

	it('z.enum drift vs literal union -> correctly REJECTED', () => {
		type Role = {role: 'admin' | 'user'};
		const enumGood = schemaFor<Role>()(
			z.object({role: z.enum(['admin', 'user'])}),
		);
		void enumGood;

		const enumWider = schemaFor<Role>()(
			// @ts-expect-error correct: enum widened with an extra member `guest`
			z.object({role: z.enum(['admin', 'user', 'guest'])}),
		);
		void enumWider;
	});

	it('.default() single type param (input optional, output required) -> correctly REJECTED', () => {
		// `z.number().default(0)` has input `number | undefined` (optional key) and
		// output `number`. With one type param Out defaults to In, so output != input.
		type DefOut = {n: number};
		const defForgot = schemaFor<DefOut>()(
			// @ts-expect-error correct: single-param on an asymmetric schema (input is optional)
			z.object({n: z.number().default(0)}),
		);
		void defForgot;

		// The fix: supply both params (input optional, output required).
		type DefIn = {n?: number};
		const defGood = schemaFor<DefIn, DefOut>()(
			z.object({n: z.number().default(0)}),
		);
		void defGood;
	});

	it('z.brand() vs a hand-written branded type -> REJECTED (use Zod brand in the canonical type)', () => {
		type HandRolledUserId = string & {readonly __brand: 'UserId'};
		const handRolled = schemaFor<{id: HandRolledUserId}>()(
			// @ts-expect-error correct: Zod's `string & $brand<'UserId'>` != hand-written brand
			z.object({id: z.string().brand<'UserId'>()}),
		);
		void handRolled;

		// The fix: derive the canonical brand from Zod, pinning both sides
		// (input is plain `string`, output is the Zod brand).
		const idSchema = z.string().brand<'UserId'>();
		type ZodUserId = z.output<typeof idSchema>;
		const withZodBrand = schemaFor<{id: string}, {id: ZodUserId}>()(
			z.object({id: idSchema}),
		);
		void withZodBrand;
	});
});
