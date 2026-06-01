# Edge cases: where exact identity can misfire

`schemaFor` pins a Zod schema's input/output to canonical TypeScript types using
**exact type identity** — the well-known
[`Equals` trick](https://github.com/microsoft/TypeScript/issues/27024):

```ts
type AssertEqual<T, U> =
	(<V>() => V extends T ? 1 : 2) extends <V>() => V extends U ? 1 : 2
		? true
		: false;
```

TypeScript has **no built-in type-equality operator** (the long-running request
[TS#27024](https://github.com/microsoft/TypeScript/issues/27024) /
[TS#48100](https://github.com/microsoft/TypeScript/issues/48100)), so this
comparison is _implementation-defined_. It is extremely reliable for the shapes
`schemaFor` targets (flat objects, primitives, unions, enums, transforms), but
there are documented corners worth knowing.

All cases below are **empirically verified** against the real `schemaFor`
(TypeScript 5.9.3, Zod 4.4.3). Most are pinned as `@ts-expect-error` assertions
in [`packages/zod-schema-for/test/edge-cases.test.ts`](../packages/zod-schema-for/test/edge-cases.test.ts),
so they cannot silently drift across TypeScript/Zod upgrades.

## Two failure directions

- **False alarm** — a _correct_ schema is rejected (compile error). Annoying but
  **safe**: you cannot ship a wrong schema, you just have to reshape your
  canonical type.
- **False pass** — a _wrong_ schema is accepted. **Dangerous** — your pin lies.

`schemaFor` has exactly **one** known false pass (optional keys under
`exactOptionalPropertyTypes` on TypeScript < 6.0; see below). Everything else is
either correct or a (safe) false alarm.

## Summary table

| # | Situation | Result | Verdict | Fix |
| --- | --- | --- | --- | --- |
| 1 | Intersection canonical `{a} & {b}` vs flat schema | rejected | **false alarm** | flatten the canonical type to `{a; b}` |
| 2 | Zod `.and()` schema (`{a} & {b}`) vs flat canonical `{a; b}` | rejected | **false alarm** | pin against the intersection shape, or use `z.object({a, b})` |
| 3 | Union-of-objects `{a:string} \| {a:number}` vs object-of-union `{a:string\|number}` | rejected | **false alarm** | align the shapes |
| 4 | `readonly` keys vs (always-mutable) Zod schema | rejected | **correct** (a strength) | drop `readonly`, or accept it cannot be pinned |
| 5 | `z.any()` / `z.unknown()` vs concrete type | rejected | **correct** | — (no false pass; bidirectional identity rejects `any`) |
| 6 | `z.string().brand<'X'>()` vs hand-written `string & {__brand}` | rejected | **correct-ish** | use Zod's brand in the canonical type (see below) |
| 7 | Nested object with extra/wrong key | rejected | **correct** | identity recurses — this is desired |
| 8 | `z.tuple([...])` vs `T[]` (or vice-versa) | rejected | **correct** | match tuple↔tuple / array↔array |
| 9 | `z.enum([...])` widened/narrowed vs literal union | rejected | **correct** | keep the enum members in sync |
| 10 | `.default()`/`.catch()` single type param (input optional, output required) | rejected | **correct** | supply both params: `schemaFor<In, Out>()` |
| 11 | Optional `{name?}` + `z.string().optional()`, **EOPT off** | accepted | **fine** | — types are genuinely equal |
| 12 | Optional `{name?}` + `z.string().optional()`, **EOPT on, TS < 6.0** | accepted | ⚠️ **false pass** | TS 6.0+, `z.exactOptional()`, or `{name?: T \| undefined}` |
| 13 | `string \| number` vs `number \| string` (union reorder) | accepted | **correct** | — |
| 14 | `z.record(brandedKey, V)` | (Partial) | **Zod quirk** | Zod infers `Partial<Record<...>>` for branded/enum keys |

## The cases that actually bite

### 1 & 2. Intersections — `{a} & {b}` is not identical to `{a; b}` (FALSE ALARM)

The `Equals` trick treats an intersection as a distinct identity from the
equivalent flat object (see the long discussion under
[TS#27024](https://github.com/microsoft/TypeScript/issues/27024) and the
attempted fixes [#60726](https://github.com/microsoft/TypeScript/pull/60726) /
[#60868](https://github.com/microsoft/TypeScript/pull/60868)). This bites from
**both** directions:

```ts
// (1) intersection on the CANONICAL side
type WithMeta = {id: string} & {createdAt: number};
schemaFor<WithMeta>()(z.object({id: z.string(), createdAt: z.number()}));
// ❌ rejected (false alarm). Fix: type WithMeta = {id: string; createdAt: number};

// (2) intersection on the SCHEMA side (z.and / z.intersection)
type FlatAB = {a: number; b: string};
schemaFor<FlatAB>()(z.object({a: z.number()}).and(z.object({b: z.string()})));
// ❌ rejected (false alarm). Fix: pin against {a: number} & {b: string},
//    or write a single z.object({a, b}) so the inferred type is flat.
```

**Rule:** prefer **flat object types** in canonical definitions, and prefer a
single `z.object({...})` over `.and()` when you want a flat inferred type.

### 3. Object-of-union vs union-of-objects (FALSE ALARM)

`{a: string} | {a: number}` and `{a: string | number}` are different identities.
Keep the shape consistent between your canonical type and what the schema infers.

### 6. `.brand()` does not match a hand-written branded type

Zod's `z.string().brand<'UserId'>()` infers the output type
`string & z.$brand<'UserId'>` (Zod's own nominal brand), whose **input** stays a
plain `string`. A hand-written brand like `string & {readonly __brand: 'UserId'}`
is a _different_ nominal type, so exact identity rejects it:

```ts
type UserId = string & {readonly __brand: 'UserId'};
schemaFor<{id: UserId}>()(z.object({id: z.string().brand<'UserId'>()}));
// ❌ output is `string & $brand<'UserId'>`, not your `UserId`
```

**Fix:** derive the canonical brand from Zod, or pin both sides explicitly:

```ts
const idSchema = z.string().brand<'UserId'>();
type UserId = z.output<typeof idSchema>; // string & $brand<'UserId'>
schemaFor<{id: string}, {id: UserId}>()(z.object({id: idSchema})); // ✅
```

This is "correct-ish": the two brands really are different types, so identity is
technically right to reject — but it surprises people who hand-roll brands.

### 12. ⚠️ The one false pass: optional keys under `exactOptionalPropertyTypes`

Zod's `.optional()` infers `{name?: string | undefined}`, while a canonical
`{name?: string}` is **not** the same type under `exactOptionalPropertyTypes`
(which TS 5.9+ `tsc --init` now enables by default). Due to a long-standing bug
in the `Equals` trick ([TS#61547](https://github.com/microsoft/TypeScript/issues/61547),
fixed in TypeScript 6.0 via [#61683](https://github.com/microsoft/TypeScript/pull/61683)),
the two are treated as equal on TS < 6.0 — so `schemaFor<{name?: string}>()`
**accepts** a `z.string().optional()` field even though the schema's inferred
type is wider (it admits an explicit `{name: undefined}`).

This is the only case where `schemaFor` lets a real mismatch through.
Mitigations:

- Upgrade to **TypeScript 6.0+**, which fixes the underlying equality bug.
- Use **`z.string().exactOptional()`** (added in Zod, Dec 2025), which infers
  `{name?: string}` to exactly match the canonical type.
- Or write the canonical type as `{name?: string | undefined}` to match Zod's
  default `.optional()` output, so the comparison is exact and honest.

Background: Zod intentionally adds `| undefined` to `.optional()`
([Zod#3186](https://github.com/colinhacks/zod/issues/3186),
[Zod#635](https://github.com/colinhacks/zod/issues/635)); `.exactOptional()` was
added precisely for this scenario.

## The cases that are FINE (better than older guidance claims)

- **Nested objects** — identity recurses; extra/wrong keys in nested objects are
  caught (case 7).
- **Arrays, tuples, enums, `Date`, `bigint`, discriminated unions, records,
  `.nullable()`, recursive/`get`-based schemas** — all pin correctly.
- **`.default()` / `.catch()` with two params** — input (optional) and output
  (required) are pinned independently; this is the normal transform/asymmetry
  case, and forgetting the second param correctly errors (case 10).
- **Union reordering** — `string | number` ≡ `number | string` (case 13).
- **Optional `.optional()` without `exactOptionalPropertyTypes`** — genuinely
  equal, no false alarm (case 11). Zod 4 also distinguishes
  `z.string().optional()` (`{a?: string | undefined}`) from
  `z.string().or(z.undefined())` (`{a: string | undefined}`).

## Mitigations (cheat sheet)

- Prefer **flat object types**; avoid `&` in both the canonical type and the
  schema (use a single `z.object({...})`).
- Keep the **union shape** consistent (object-of-union vs union-of-objects).
- For **brands**, derive the canonical type from `z.output<typeof schema>`.
- Under **`exactOptionalPropertyTypes`**, use `z.exactOptional()` or write
  `{key?: T | undefined}` canonical types until you're on TS 6.0+.
- Avoid **`strictNullChecks: false`**: Zod then infers every key as optional,
  causing widespread false alarms (a Zod/TS interaction, not `schemaFor`).
- **Pin your TypeScript version in CI.** The `Equals` trick has had rare
  version-specific regressions (e.g. branded template literals on TS 5.1;
  optional-property exactness fixed in 5.9 / 6.0). The type-level tests under
  `vitest --typecheck` catch any such drift immediately.

## References

- TS#27024 — type-level equality operator (the `Equals` trick): https://github.com/microsoft/TypeScript/issues/27024
- TS#48100 — follow-up equality request: https://github.com/microsoft/TypeScript/issues/48100
- TS#61547 — `exactOptionalPropertyTypes` strict equality too lenient: https://github.com/microsoft/TypeScript/issues/61547
- TS#61683 — fix (TS 6.0): https://github.com/microsoft/TypeScript/pull/61683
- Zod#372 — typecheck schemas against existing types (`matches<T>()`): https://github.com/colinhacks/zod/issues/372
- Zod#3186 / Zod#635 — `.optional()` and `exactOptionalPropertyTypes`: https://github.com/colinhacks/zod/issues/3186
