# schema-for

> Tiny, zero-dependency, [Zod 4](https://zod.dev) helper that pins a Zod schema's **input** _and_ **output** types to your hand-written canonical TypeScript types — with **exact identity**.

`schemaFor<In, Out>()` wraps a Zod schema and forces, at compile time, that:

- the schema's **input** type (`z.input`) is _exactly_ your canonical `In`, and
- the schema's **output** type (`z.output`) is _exactly_ your canonical `Out`.

Unlike the common `const s: z.ZodType<Out>` annotation — which only checks
**assignability** — `schemaFor` uses **exact type identity**. That means it also
catches **extra keys** and **narrowed values** that the annotation silently lets
through. It is **transform-aware**: `In` and `Out` can differ, so it works for
request-body → handler-output pipelines.

It returns the schema **unchanged** at runtime (zero runtime cost), so
`schema.parse(x)` still returns a plain, readable object.

## Install

```sh
pnpm add -D schema-for
pnpm add zod        # zod 4 is a peer dependency
```

`schema-for` has **zero runtime dependencies**; `zod` (`^4`) is a peer dependency.

## Usage

The canonical TypeScript types stay the source of truth; the schema must conform
to them, exactly.

### Non-transform (input === output): one type param

```ts
import {z} from 'zod';
import {schemaFor} from 'schema-for';

type User = {id: string; name: string};

const User = schemaFor<User>()(
	z.object({id: z.string(), name: z.string()}),
);

User.parse({id: 'a', name: 'Alice'}); // => { id: string; name: string }
```

### Transform (input !== output): two type params

A classic case: a **request body** comes in as strings, and the **response /
handler** wants stronger types (a lowercased hex string, a numeric amount).

```ts
import {z} from 'zod';
import {schemaFor} from 'schema-for';

type Hex = `0x${string}`;

type RequestIn = {address: string; amount: string}; // request body (the wire)
type ResponseOut = {address: Hex; amount: number}; // handler / response

const CreateTransfer = schemaFor<RequestIn, ResponseOut>()(
	z.object({
		address: z
			.string()
			.regex(/^0x[0-9a-fA-F]+$/)
			.transform((s) => s.toLowerCase() as Hex),
		amount: z
			.string()
			.regex(/^[0-9]+$/)
			.transform((s) => Number(s)),
	}),
);

const parsed = CreateTransfer.parse({address: '0xABCDEF', amount: '1000'});
// parsed: { address: Hex; amount: number }  (a readable object)
// => { address: '0xabcdef', amount: 1000 }
```

Read it as "**a schema for `RequestIn` → `ResponseOut`**": validate the
request-side **input**, produce the response-side **output**.

If you **forget the second param** on a transform schema, the inferred output
won't equal the (defaulted) input, and you get a **compile error** — so you
can't silently mis-pin.

## Why exact identity? (`schemaFor` vs `z.ZodType<...>`)

The widely-used `const s: z.ZodType<Canonical>` annotation only checks
**assignability**, which leaves real gaps. `schemaFor` checks **exact identity**.

For `type Canonical = {a: string; b: number}`:

| Schema drift                                  | `z.ZodType<Canonical>` (assignability) | `schemaFor<Canonical>()` (exact) |
| --------------------------------------------- | -------------------------------------- | -------------------------------- |
| Missing key (`{a}`)                           | ❌ errors                              | ❌ errors                        |
| Wrong type (`b: string`)                      | ❌ errors                              | ❌ errors                        |
| **Extra key** (`{a, b, c}`)                   | ✅ **false-passes**                    | ❌ errors                        |
| Widened value (`a: string \| number`)         | ❌ errors                              | ❌ errors                        |
| **Narrowed value** (`a: 'x'` literal)         | ✅ **false-passes**                    | ❌ errors                        |
| Input-side drift (transform)                  | not checked (single-arg form)          | ❌ errors                        |

The two **false-passes** (extra keys, narrowed values) are precisely the holes
`schemaFor` closes. See [`packages/schema-for/test`](./packages/schema-for/test)
for the full, type-level proof matrix (validated by `vitest --typecheck`).

## Caveats (where exact identity can misfire)

"Exact identity" here is the well-known
[`Equals` trick](https://github.com/microsoft/TypeScript/issues/27024) —
TypeScript has **no built-in type-equality operator**, so the comparison is
_implementation-defined_ and has a few known edge cases. These are **verified**
(TS 5.9.3, Zod 4.4.3). Two directions matter:

- **False alarm** — a _correct_ schema is rejected (compile error). Annoying, but **safe**.
- **False pass** — a _wrong_ schema is accepted. Dangerous — your pin would lie.

Most rough edges are **false alarms** (safe) that you fix by reshaping the
canonical type. There is **one false pass** to be aware of, and it only triggers
under `exactOptionalPropertyTypes` on TypeScript < 6.0:

| Canonical type | Result | Verdict | Fix |
| --- | --- | --- | --- |
| Intersection `{id: string} & {createdAt: number}` | rejected | **false alarm** | flatten to `{id: string; createdAt: number}` |
| Union-of-objects `{a: string} \| {a: number}` vs schema's object-of-union `{a: string \| number}` | rejected | **false alarm** | align the shapes (use whichever form the schema infers) |
| `readonly` keys (`{readonly id: string}`) | rejected | **correct** (a strength) | Zod has no `readonly`; either drop `readonly` from the canonical type or accept that mutable schemas can't pin a `readonly` type |
| `z.any()` / `z.unknown()` vs a concrete canonical type | rejected | **correct** | no false pass here — `any` does not satisfy the bidirectional equality |
| Optional `{name?: string}` with `z.string().optional()`, **`exactOptionalPropertyTypes` OFF** | accepted | **fine** | — the types are genuinely equal without EOPT |
| Optional `{name?: string}` with `z.string().optional()`, **`exactOptionalPropertyTypes` ON, TS < 6.0** | accepted | ⚠️ **false pass** | see below |

### ⚠️ The one false pass: optional keys under `exactOptionalPropertyTypes`

Zod's `.optional()` infers `{ name?: string \| undefined }`, while a canonical
`{ name?: string }` is **not** the same type under `exactOptionalPropertyTypes`
(which TS 5.9+ `tsc --init` now enables by default). Due to a long-standing bug
in the `Equals` trick ([TS #61547](https://github.com/microsoft/TypeScript/issues/61547),
fixed in TypeScript 6.0 via [#61683](https://github.com/microsoft/TypeScript/pull/61683)),
the two are treated as equal on TS < 6.0 — so `schemaFor<{ name?: string }>()`
**accepts** a `z.string().optional()` field even though the schema's inferred
type is wider (it admits an explicit `{ name: undefined }`).

This is the only case where `schemaFor` lets a real mismatch through. Mitigations:

- Upgrade to **TypeScript 6.0+**, which fixes the underlying equality bug.
- Use **`z.string().exactOptional()`** (added in Zod, Dec 2025), which infers
  `{ name?: string }` to exactly match the canonical type.
- Or write the canonical type as `{ name?: string \| undefined }` to match Zod's
  default `.optional()` output, so the comparison is exact and honest.

Practical guidance:

- Prefer **flat object types** in the canonical definitions you pin against;
  compose them with mapped types rather than `&` intersections.
- Keep the union shape (`object-of-union` vs `union-of-objects`) consistent
  between your canonical type and what the schema infers.
- Under `exactOptionalPropertyTypes`, prefer `z.exactOptional()` or write
  `{ key?: T \| undefined }` canonical types (until you're on TS 6.0+).
- Avoid `strictNullChecks: false`: Zod then infers every key as optional, which
  causes widespread false alarms (this is a Zod/TS interaction, not `schemaFor`).
- **Pin your TypeScript version in CI.** The `Equals` trick has had rare
  version-specific regressions (e.g. branded template literals on some 5.x
  releases). Your type-level tests running under `vitest --typecheck` will catch
  any such drift immediately.

For flat objects, primitives, unions, enums, and transforms, the pattern is
reliable — the one thing to actively avoid is intersection types in the
canonical definitions you assert against.

## No dependency? Copy this.

The helper is tiny and has no runtime code. If you'd rather not add a dependency,
copy this **verbatim** into your project (kept in sync with the published source
by `pnpm readme:check` in CI):

<!-- BEGIN: src/index.ts -->

```ts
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
```

<!-- END: src/index.ts -->

## Development

This is a pnpm monorepo. The package lives under
[`packages/schema-for`](./packages/schema-for).

```sh
pnpm install
pnpm build          # tsc -> dist
pnpm test           # vitest run --typecheck (runtime + type-level tests)
pnpm format         # prettier --write
pnpm format:check   # prettier --check (also runs readme:check)
pnpm readme         # regenerate the copy-paste block above from src/index.ts
pnpm readme:check   # fail if the copy-paste block drifted from src/index.ts
```

The `readme:check` step is wired into `format:check` and `prepublishOnly`, so a
drifted README blocks publish.

## License

MIT
