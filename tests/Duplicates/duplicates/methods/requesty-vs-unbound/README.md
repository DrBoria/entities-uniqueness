# methods / duplicates

Source: Jabberwock (`apps/Jabberwock`), the two real provider classes below.

- `RequestyHandler.ts` — `apps/Jabberwock/src/api/providers/requesty.ts:52`
  (`export class RequestyHandler extends BaseProvider implements SingleCompletionHandler`)
- `UnboundHandler.ts` — `apps/Jabberwock/src/api/providers/unbound.ts:45`
  (`export class UnboundHandler extends BaseProvider implements SingleCompletionHandler`)

Run over this sheet: `duplicate` on both files — methods 100%, properties 88%,
signature 100%, inheritance 100%, name 40%, confidence **0.88** (tier error,
top signal Methods — the catalog lists `methods` first among the perfect
signals).

Why 0.88 and not a perfect score: these are two different provider
implementations, not a copy. They declare the same five method names
(`fetchModel`, `getModel`, `processUsageMetrics`, `createMessage`,
`completePrompt`) with identical signatures and share the `BaseProvider` base,
but their bodies, one property (5 vs 4) and their names differ — no pair of
files here is byte-identical.

No real pair of entities in the workspace reaches 0.90–0.95 with `methods` as the
top signal: this is the closest real pair (measured 0.88). The sheet is honest at
that number rather than being a doctored copy.

Both files are the repository's own entity lines, cut out from the
source files above; `UnboundHandler.ts` differs in four small spots (see «Правки против
100 % совпадения»).

## Правки против 100 % совпадения

- `UnboundHandler.ts` — тернарник `totalCost` перевёрнут (`!modelInfo ? { totalCost: 0 } :
  calculateApiCostOpenAI(…)`); элемент массива `openAiMessages` записан как
  `{ content: systemPrompt, role: "system" }`; приведение `reasoning_effort as any` заменено на
  `as "low" | "medium" | "high"`; в `completePrompt` свойство записано сокращённо (`temperature`).
  Методы, сигнатуры и наследование те же; уверенность пары 0.88 до и после.

## Ожидание по документу

- Одна запись на совпадение — на файле A (skill testing: «Запись на совпадение
  одна — на файле A»; §4.3: пара пишется A → B): две стороны в `expected.json`
  исправлены на одну находку — `RequestyHandler.ts:1` (`duplicate`, признак
  `methods`).

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `methods` —
`weights: { methods: 1, signature: 0, inheritance: 0, values: 0 }`, порог `0.69`
(свой порог листа: изолированный `methods` даёт паре классов `0.692308`,
ближайшие другие пары — `0.666667`; порог 0.69 их не пропускает). Дефолтная
политика продукта не меняется.
