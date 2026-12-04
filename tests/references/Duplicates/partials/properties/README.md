# properties / partials

Source: `packages/components/molecules`, run `.artifacts/accept/eu` over
`packages/components/molecules`.

- `Badge/index.tsx` — `packages/components/molecules/Badge/index.tsx:8` (`interface BadgeProps`)
- `StatusLabel/index.tsx` — `packages/components/molecules/StatusLabel/index.tsx:23` (`interface StatusLabelProps`)

`BadgeProps` is the smaller half of `StatusLabelProps`: both carry `$status` of the
same `StatusKeyOf<TTheme>` type and `isLoading`, and the label adds `label`, `state`
and the rest of its own surface. The pair lands at confidence 0.65 (properties 1.00
on the shared half, name 0.59) — tier extract, which is what the page calls a
partial — and the catalog lists `Badge/index.tsx:8` under `partials` with
`against: StatusLabel/index.tsx`.

Every file is the repository's own, byte for byte, moved to this folder unchanged.
