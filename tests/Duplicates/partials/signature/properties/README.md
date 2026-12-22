# properties / partials

Source: `packages/components/molecules`, taken from an accept run over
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

## Ожидание по документу

- Одна запись на совпадение — на файле A (skill testing: «Запись на совпадение
  одна — на файле A»; §4.3: пара пишется A → B): находка одна —
  `Badge/index.tsx:8` (`duplicate`).
- §6 item 11: `duplicatedPart` — только когда одна запись пары лежит внутри
  другой (`records.parent_record_id`); здесь обе записи верхнего уровня, значит
  совпавшая пара — `duplicate`, а не часть (поле `partials` в `expected.json`
  убрано).

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `signature` —
`weights: { signature: 1, methods: 0, inheritance: 0, values: 0 }`, порог `0.4`
(свой порог листа: §5.0 — `score_cat = raw × conf`; изолированный `signature`
даёт паре `0.406250`, следующая пара — `0`). Дефолтная политика продукта не
меняется.
