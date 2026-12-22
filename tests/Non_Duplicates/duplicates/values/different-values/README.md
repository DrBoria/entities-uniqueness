# values / different values

Two object literals declare the same four fields with the same canonical types
(`host: string`, `port: number`, `retries: number`, `poolSize: number`) and
different literals.

Why the sheet is here and what it proves: the model has NO veto and no fast path,
so the shape still agrees and the pair is a finding (score 0.53). What the
disagreeing values change is the KIND — `values.leaf` is a mismatch at every
path, so the pair is `duplicatedPart`, never `duplicate`: the two literals share
a shape, not a content. A copy that had kept the same literals would be reported
as a `duplicate`.

## Ожидание по документу

- По skill testing `Non_Duplicates` — лист молчит: ожидание — `findings: []`
  (прежнее ожидание находки `duplicatedPart` на `a.ts` внутри `Non_Duplicates`
  было ошибкой листа).
- При изолированном признаке `values` (§6 item 12 — реальные наблюдения:
  `3==3` и `true==true` — `match`, `250 vs 200` — `1 − |a−b|/max = 0.8`,
  `timeoutMs → unavailable`) `score_cat = 0.219021` < 0.504 — пара порога не
  достигает, лист молчит.

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `values` —
`weights: { values: 1, methods: 0, signature: 0, inheritance: 0 }`, порог `0.504`
(дефолт EU, §5 «Пример 3»). Дефолтная политика продукта не меняется.
