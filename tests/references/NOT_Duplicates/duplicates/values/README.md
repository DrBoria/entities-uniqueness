# values / duplicates

Source: `packages/follow-architecture`, run `.artifacts/accept/eu` over
`packages/follow-architecture/entities` and `packages/follow-architecture/rules`.

- `entities/context.ts` — `packages/follow-architecture/entities/context.ts:16` (`type FileContext`)
- `rules/name.ts` — `packages/follow-architecture/rules/name.ts:10` (`type FileVarsCtx`)

The second half of the "not a duplicate" story that `Duplicates/duplicates/methods` tells
from the other side. `FileVarsCtx` is literally a slice of `FileContext` — `rel`,
`basename` and `facts` all live in the big run context — but three of sixteen members is
0.44 on properties and 0.31 on name, 0.42 overall. That is above the warn floor, so the
pair is measured and shown in the verbose section of the CLI report, and below the
extract floor (0.50), so it is never a finding and never a partial: silence is the
faithful expectation. The sheet fails if the engine starts treating "some of the same
member names" as a copy.
