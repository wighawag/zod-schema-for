// Full false-pass / false-alarm matrix for the `schemaFor<In, Out = In>()` helper.
// Covers transform (two-param) AND non-transform (single-param) usage, plus the
// input-side drift and forgot-second-param safety nets. `@ts-expect-error` marks
// lines we EXPECT to error; if an expectation is wrong, the typecheck fails this
// file ("unused" directive or a surprise error).
//
// These are TYPE-LEVEL assertions: they run via `vitest --typecheck`
// (wired into `pnpm test`). The single runtime check proves the parsed result
// is a readable object (no morph-fn leak).
import {describe, it, expect} from 'vitest';
import {z} from 'zod';
import {schemaFor} from '../src/index.js';

type Hex = `0x${string}`;

// Canonical sides for a transform schema:
type In = {address: string; amount: string}; // request body
type Out = {address: Hex; amount: number}; // response / handler

// A correct schema fragment we reuse.
const goodAddress = z
	.string()
	.regex(/^0x[0-9a-fA-F]+$/)
	.transform((s) => s.toLowerCase() as Hex);
const goodAmount = z
	.string()
	.regex(/^[0-9]+$/)
	.transform((s) => Number(s));

describe('schemaFor', () => {
	it('(0) CORRECT schema -> no error, and parses to a readable object', () => {
		const Good = schemaFor<In, Out>()(
			z.object({address: goodAddress, amount: goodAmount}),
		);
		const parsed = Good.parse({address: '0xABCDEF', amount: '1000'});

		// readable object, typed (no morph-fn leak):
		const _readAddr: Hex = parsed.address;
		const _readAmt: number = parsed.amount;
		void _readAddr;
		void _readAmt;

		expect(parsed).toEqual({address: '0xabcdef', amount: 1000});
	});

	it('(1) MISSING key (output missing `amount`) -> error', () => {
		const _missing = schemaFor<In, Out>()(
			// @ts-expect-error missing `amount`
			z.object({address: goodAddress}),
		);
		void _missing;
	});

	it('(2) WRONG output value type (`amount` stays string) -> error', () => {
		const _wrong = schemaFor<In, Out>()(
			// @ts-expect-error `amount` output is string, not number
			z.object({address: goodAddress, amount: z.string()}),
		);
		void _wrong;
	});

	it('(3) EXTRA key (`c`) -> error (annotation false-passes; schemaFor must not)', () => {
		const _extra = schemaFor<In, Out>()(
			// @ts-expect-error extra key `c` not in canonical type
			z.object({address: goodAddress, amount: goodAmount, c: z.boolean()}),
		);
		void _extra;
	});

	it('(4) WIDENED output value (`amount` is number | string) -> error', () => {
		const _wider = schemaFor<In, Out>()(
			// @ts-expect-error `amount` output widened to number | string
			z.object({
				address: goodAddress,
				amount: z
					.string()
					.regex(/^[0-9]+$/)
					.transform((s) => (s === '0' ? '0' : Number(s))),
			}),
		);
		void _wider;
	});

	it('(5) NARROWED output value (`amount` is literal 0) -> error (annotation false-passes)', () => {
		const _narrower = schemaFor<In, Out>()(
			// @ts-expect-error `amount` output narrowed to literal 0
			z.object({
				address: goodAddress,
				amount: z.string().transform(() => 0 as const),
			}),
		);
		void _narrower;
	});

	it('(6) INPUT-side drift (declared input is number, schema input is string) -> error', () => {
		type InWrong = {address: string; amount: number};
		const _inputDrift = schemaFor<InWrong, Out>()(
			// @ts-expect-error input `amount` is string, not the declared number
			z.object({address: goodAddress, amount: goodAmount}),
		);
		void _inputDrift;
	});

	it('(7) SINGLE type param (Out defaults to In) for a NON-transform schema', () => {
		type Plain = {id: string; n: number};
		const _plainGood = schemaFor<Plain>()(
			z.object({id: z.string(), n: z.number()}),
		);
		void _plainGood;

		const _plainMissing = schemaFor<Plain>()(
			// @ts-expect-error missing `n`
			z.object({id: z.string()}),
		);
		void _plainMissing;

		const _plainExtra = schemaFor<Plain>()(
			// @ts-expect-error extra key `x`
			z.object({id: z.string(), n: z.number(), x: z.boolean()}),
		);
		void _plainExtra;
	});

	it('(8) Forgetting the 2nd param on a TRANSFORM schema -> error', () => {
		const _forgotSecond = schemaFor<In>()(
			// @ts-expect-error single-param on a transform: output (number) != input (string)
			z.object({address: goodAddress, amount: goodAmount}),
		);
		void _forgotSecond;
	});
});
