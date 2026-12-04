# structure / partials

Source: `packages/components/atoms`, run `.artifacts/accept/eu` over
`packages/components/atoms`.

- `Stat/StatProps` — `packages/components/atoms/Stat/index.tsx:6` (`interface StatProps`)
- `MonoText/MonoTextProps` — `packages/components/atoms/MonoText/index.tsx:5` (`interface MonoTextProps`)

The pair that must NOT become a partial row. Both are small prop types of the same atom
folder, and they share no member at all: `StatProps` names `label`, `value`, `$status`,
`MonoTextProps` names `$tone`, `$size`, `as` (plus the inherited HTML attributes of a
different element). With properties at zero the engine has nothing to divide, so the
pair never reaches the extract floor and the report says nothing — no finding, no
`partials` row. The sheet fails if a partial is ever inferred from "two prop types in
the same folder".
