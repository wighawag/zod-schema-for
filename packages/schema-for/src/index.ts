import type {z} from 'zod';

/** Exact type identity (the well-known "Equals" trick). Pure type-level. */
export type AssertEqual<T, U> =
	(<V>() => V extends T ? 1 : 2) extends <V>() => V extends U ? 1 : 2
		? true
		: false;

/**
 * A Zod schema whose input AND output are pinned to canonical TS types, inline.
 *
 * It returns the schema UNCHANGED at runtime, but the type checker enforces
 * EXACT identity (not mere assignability) between:
 *   - the schema's INPUT type  (`z.input`)  and `In`   (request-body side)
 *   - the schema's OUTPUT type (`z.output`) and `Out`  (response / handler side)
 *
 * Because it is exact identity rather than assignability, it ALSO catches extra
 * keys and over-narrowed/over-widened values that a bare `z.ZodType<...>`
 * annotation would silently accept.
 *
 * `Out` defaults to `In`, so a single type param suffices for non-transform
 * schemas. For a transform schema you must supply both params — if you forget
 * the second one, the output won't equal `In` and you get a compile error, so
 * you can't silently mis-pin.
 *
 * @example
 * // non-transform (input === output): one type param
 * type User = {id: string; name: string};
 * const User = schemaFor<User>()(z.object({id: z.string(), name: z.string()}));
 *
 * @example
 * // transform (input !== output): two type params
 * type Hex = `0x${string}`;
 * type RequestIn = {address: string; amount: string};
 * type ResponseOut = {address: Hex; amount: number};
 * const CreateTransfer = schemaFor<RequestIn, ResponseOut>()(
 * 	z.object({
 * 		address: z
 * 			.string()
 * 			.regex(/^0x[0-9a-fA-F]+$/)
 * 			.transform((s) => s.toLowerCase() as Hex),
 * 		amount: z
 * 			.string()
 * 			.regex(/^[0-9]+$/)
 * 			.transform((s) => Number(s)),
 * 	}),
 * );
 * CreateTransfer.parse(data); // returns ResponseOut (a readable object)
 */
export const schemaFor =
	<In, Out = In>() =>
	<S extends z.ZodType<any, any, any>>(
		schema: AssertEqual<z.input<S>, In> extends true
			? AssertEqual<z.output<S>, Out> extends true
				? S
				: S & {
						'output does not match canonical type': {
							expected: Out;
							got: z.output<S>;
						};
					}
			: S & {
					'input does not match canonical type': {
						expected: In;
						got: z.input<S>;
					};
				},
	): S =>
		schema;
