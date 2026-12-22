# inheritance / duplicates

Source: Jabberwock (`apps/Jabberwock`), the two real provider classes below.

- `LmStudioHandler.ts` — `apps/Jabberwock/src/api/providers/lm-studio.ts:21`
  (`export class LmStudioHandler extends BaseProvider implements SingleCompletionHandler`)
- `UnboundHandler.ts` — `apps/Jabberwock/src/api/providers/unbound.ts:45`
  (`export class UnboundHandler extends BaseProvider implements SingleCompletionHandler`)

Run over this sheet: `duplicate` on both files — inheritance 100%, properties
85%, methods 76%, signature 67%, confidence **0.73** (tier error).

Top signal is `inheritance`, not `methods`: both classes extend `BaseProvider`
and implement `SingleCompletionHandler`, so the two shared bases give the full
100% — the strongest raw signal of the pair. Their own method sets differ
(`LmStudioHandler` has `createMessage`/`getModel`/`completePrompt`;
`UnboundHandler` adds `fetchModel`/`processUsageMetrics`), so `methods` is only
76%. That is exactly the relation this sheet checks: two sibling
implementations under one base, not two copies. Confidence is whatever the
engine gives (0.73), and it is not a perfect score.

Both files are the repository's own entity lines, cut out from the
source files above; `UnboundHandler.ts` differs by one local name and one property order
(see «Правки против 100 % совпадения»).

## Правки против 100 % совпадения

- `UnboundHandler.ts` — локаль `openAiMessages` переименована в `unboundedMessages` (в обоих
  использованиях), элемент массива записан как `{ content: systemPrompt, role: "system" }`.
  Класс тот же, наследование и методы те же; побайтового повтора значения из `LmStudioHandler.ts` нет.

## Ожидание по документу

- Одна запись на совпадение — на файле A (skill testing: «Запись на совпадение
  одна — на файле A»; §4.3: пара пишется A → B): две стороны в `expected.json`
  (`LmStudioHandler.ts:1` и `UnboundHandler.ts:1`) исправлены на одну находку —
  `LmStudioHandler.ts:1` (`duplicate`, признак `inheritance`).

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `inheritance` —
`weights: { inheritance: 1, methods: 0, signature: 0, values: 0 }`, порог `0.4`
(свой порог листа: §5.0 — `score_cat = raw × conf`; две общие базы дают
`raw = 1`, `mass = 2`, `volume = 1/2`, `validity = 4/5` → `0.400000`, следующая
пара — `0`). Дефолтная политика продукта не меняется.
