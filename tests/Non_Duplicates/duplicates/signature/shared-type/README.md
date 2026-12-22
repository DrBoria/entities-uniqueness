# properties / shared type (синтетика — synthetic)

Two classes (`LedgerExporter` / `BannerUploader`) declare the same fourteen
callback names, and EVERY one of those properties is typed with the single
imported declaration `AsyncHandler` (`lib/types.ts`).

This is the boundary the shared-usage rule draws:

- the property NAMES are declared on both sides, so `properties.propertyName`
  still compares them;
- the property TYPES are one imported declaration, so `properties.propertyType`
  observes `notApplicable` for every shared name — using a type is not
  declaring it. The engine drops those observations from the category score and
  from the evidence volume, and the remaining name agreement is not enough to
  clear the cut.

The pair is deliberately built so it IS a finding without the rule: every type
text is identical, so the type observations used to add 56 units of volume and
the score reached the cut. With the rule the verdict is far below it — this
sheet fails (a finding appears) if the `notApplicable` branch is changed to
`match`.

Expected: no finding.

## Правка фикстуры и ожидание по документу

- Признак листа — `signature`. По документу (§4.1/§4.3: типы членов — реальные
  наблюдения; §5 «Пример 3», строка `signature`: 4 типа + имя; §6 item 12 —
  реальные наблюдения, не заглушка) две одинаковые формы с одними и теми же 14
  именами членов и одним и тем же типом `AsyncHandler` — настоящий дубль:
  изолированный `signature` давал `0.542372` ≥ 0.504. Ветки «импортированный тип
  → `notApplicable`» в документе нет.
- Поэтому по правилу skill testing («`Non_Duplicates` … если фикстура — настоящий
  дубликат по документу, минимально меняем ФИКСТУРУ, чтобы проверяемый признак
  расходился») изменена фикстура: `b.ts` пишет тип каждого члена как
  `AsyncHandler | null` (14 строк), `a.ts` — `AsyncHandler`. Имена членов те же,
  типы — разные; изолированный `signature` даёт `0.013492` < 0.504 — лист молчит.

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `signature` —
`weights: { signature: 1, methods: 0, inheritance: 0, values: 0 }`, порог `0.504`
(дефолт EU, §5 «Пример 3»). Дефолтная политика продукта не меняется.
