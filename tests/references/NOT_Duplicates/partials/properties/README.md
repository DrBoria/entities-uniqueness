# properties / partials

Source: `packages/components/atoms`, run `.artifacts/accept/eu` over
`packages/components/atoms`.

- `Toggle/index.tsx` — `packages/components/atoms/Toggle/index.tsx` (`interface ToggleProps`)
- `Tooltip/index.tsx` — `packages/components/atoms/Tooltip/index.tsx` (`interface TooltipProps`)

Two control properties that look alike and are not: they share `label` and the same
`align` union and nothing else, which is 0.38 on properties and a name score near
zero — below the extract floor, and below the reporting floor too. The faithful
expectation is therefore silence: no finding, and NO row under `partials`. A run that
started calling this pair a partial would print it here.
