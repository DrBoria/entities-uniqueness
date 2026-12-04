# inheritance / groupOfDuplicates

Source: `packages/components/atoms`, run `.artifacts/accept/eu` over
`packages/components/atoms`.

- `Separator` — `packages/components/atoms/Separator/index.tsx:5` (`interface SeparatorProps`)
- `StatusText` — `packages/components/atoms/StatusText/index.tsx:5` (`interface StatusTextProps`)
- `Stack` — `packages/components/atoms/Stack/index.tsx:5` (`interface StackProps`)
- `SubtleText` — `packages/components/atoms/SubtleText/index.tsx:5` (`interface SubtleTextProps`)

Two families, and NOT one group of four. Every atom props type extends a different
`React.HTMLAttributes<…>`, so the inheritance signal is 1.00 inside both pairs, but the
own members say nothing across families (`$dashed`/`$status` against `$grow`,
`$tone`/`$size`): properties 0.16 and 0.22, name 0.36, 0.40 and 0.43 overall. Each pair
clears the warn floor and is folded into its own group of two; no cross pair clears it.
The sheet expects exactly those two groups, so it fails both when the engine glues the
four atoms into one group and when it loses a pair.
