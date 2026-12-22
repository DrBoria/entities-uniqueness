# properties / groupOfDuplicates

Source: `packages/components/molecules`, taken from an accept run over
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

## Ожидание по документу

- Одна запись на совпадение — на файле A (skill testing: «Запись на совпадение
  одна — на файле A»; §4.3: пара пишется A → B): две независимые пары → две
  находки `duplicate`: `Badge/index.tsx:8` (пара с `StatusLabel/index.tsx:23`) и
  `CodeView/highlight.ts:18` (пара с `CodeView/tokenizer.ts:23`).
- §6 item 10: две независимые пары — две находки `duplicate`, группы нет; поле
  `groups` из `expected.json` убрано.

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `signature` —
`weights: { signature: 1, methods: 0, inheritance: 0, values: 0 }`, порог `0.4`
(свой порог листа: §5.0 — `score_cat = raw × conf`; изолированный `signature`
даёт парам `0.406250` и `0.462963`, следующий кандидат — `0`). Дефолтная
политика продукта не меняется.
