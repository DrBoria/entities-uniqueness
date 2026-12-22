# routes / partials

Source: `packages/{component,utils}-uniqueness/report/user-report/src`, taken from
an accept run over `packages/component-uniqueness/report/user-report/src` and
`packages/utils-uniqueness/report/user-report/src`.

- `component-uniqueness/routes.ts` — `packages/component-uniqueness/report/user-report/src/routes.ts:10` (`interface Route`)
- `utils-uniqueness/routes.ts` — `packages/utils-uniqueness/report/user-report/src/routes.ts:7` (`interface Route`)

Both reports declare one `Route` for the tab strip: the same three members (`key`,
`label`, `nav?`) and a different list of tabs around them. The engine reads the pair as
a part-duplicate — properties 1.00 and name 1.00 on the three members it shares — so it
reports it at confidence 0.92 and still puts it in `partials`, not under `duplicates`.
That is the point of the sheet: a partial is a shape relation, not a low score. Both
files are copied from the workspace (`utils-uniqueness/routes.ts` — порядок двух членов интерфейса и порядок ключей в `NAV` другие, см. ниже), only one entity lives in each, so no
other pair can compete for the tier.

## Правки против 100 % совпадения

- `utils-uniqueness/routes.ts` — в `interface Route` строки `key` и `label` переставлены, в `NAV` объект собирается как `{ label, key }` вместо `{ key, label }`. Типы и число членов те же; `component-uniqueness/routes.ts` не тронут.

## Ожидание по документу

- Одна запись на совпадение — на файле A (skill testing: «Запись на совпадение
  одна — на файле A»; §4.3: пара пишется A → B): находка одна —
  `component-uniqueness/routes.ts:10` (`duplicate`).
- §6 item 11: обе записи — верхнего уровня, `duplicatedPart` неоткуда взяться;
  находка — `duplicate` (`partials` в `expected.json` убрано).

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `signature` —
`weights: { signature: 1, methods: 0, inheritance: 0, values: 0 }`, порог `0.504`
(дефолт EU, §5 «Пример 3»). Изолированный `signature` даёт паре `0.545455` ≥
0.504. Дефолтная политика продукта не меняется.
