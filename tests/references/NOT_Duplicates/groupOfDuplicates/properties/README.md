# properties / groupOfDuplicates

Source: `packages/components/molecules`, run `.artifacts/accept/eu` over
`packages/components/molecules`.

- `Badge/index.tsx` — `packages/components/molecules/Badge/index.tsx:8` (`interface BadgeProps`)
- `StatusLabel/index.tsx` — `packages/components/molecules/StatusLabel/index.tsx:23` (`interface StatusLabelProps`)
- `CodeView/highlight.ts` — `packages/components/molecules/CodeView/highlight.ts:18` (`const ALIASES`)
- `CodeView/tokenizer.ts` — `packages/components/molecules/CodeView/tokenizer.ts:23` (`const ALIASES`)

Two pairs, and NOT one group of four: the props pair (`BadgeProps` ⊂ `StatusLabelProps`,
0.65) and the alias maps (`ALIASES` in both tokenizer files, 0.55) say nothing to each
other — no cross pair clears the warn floor. The sheet therefore expects exactly the
two groups of two; a run that glued all four into one group fails here, and so does one
that lost either pair.
