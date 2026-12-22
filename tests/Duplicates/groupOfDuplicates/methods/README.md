# methods / groupOfDuplicates

Source: `apps/md-search/src/MatchesView`, taken from an accept run over
`apps/md-search/src`.

- `FileNode.ts` — `apps/md-search/src/MatchesView/FileNode.ts:21` (`class FileNode extends TreeNode<FileNodeProps>`)
- `LeafTreeItemNode.ts` — `apps/md-search/src/MatchesView/LeafTreeItemNode.ts:7` (`class LeafTreeItemNode extends TreeNode<LeafTreeItemNodeProps>`)
- `MatchNode.ts` — `apps/md-search/src/MatchesView/MatchNode.ts:19` (`class MatchNode extends TreeNode<MatchNodeProps>`)
- `WorkspaceFolderNode.ts` — `apps/md-search/src/MatchesView/WorkspaceFolderNode.ts:16` (`class WorkspaceFolderNode extends TreeNode<WorkspaceFolderNodeProps>`)

One tree of four node classes: every class extends `TreeNode` with its own props
interface, and the four implement the same `getChildren`/`describe`/`compare` set
(methods and signature 0.58–0.81, inheritance 1.00 within a pair, name 0.30–0.80,
tier extract).

Expectation: the sheet is ONE finding at `FileNode.ts:21` — one `groupOfDuplicates`
message whose text lists `LeafTreeItemNode` (`LeafTreeItemNode.ts:7`), `MatchNode`
(`MatchNode.ts:19`) and `WorkspaceFolderNode` (`WorkspaceFolderNode.ts:16`). The
pairs inside the group are not findings of their own.

Every file is the repository's own, byte for byte, moved to this folder unchanged.

## Ожидание по документу

- §6 item 10: класс — транзитивное замыкание совпавших пар, находка
  `groupOfDuplicates` — на первой записи класса (наименьший `record_id`). При
  изолированном `methods` совпадают пары `(4,6) 0.25`, `(4,8) 0.20`, `(6,8) 0.20`
  → класс `{4, 6, 8}` → якорь `LeafTreeItemNode.ts:7`, участники `MatchNode.ts:19`
  и `WorkspaceFolderNode.ts:16`. `FileNode.ts:21` (`record_id` 2) в класс не
  входит: пар с ним изолированный `methods` не даёт.

## Политика листа

`eslint.config.cjs` листа перекрывает дефолт продукта (skill testing; §5.0 —
веса категорий не ренормализуются): изолирован признак `methods` —
`weights: { methods: 1, signature: 0, inheritance: 0, values: 0 }`, порог `0.19`
(свой порог листа: §5.0 — `score_cat = raw × conf`, одна пара при `m = 2` даёт
`volume = 1/3`; изолированный `methods` даёт парам класса `0.25`/`0.20`/`0.20`,
следующая пара — `0`). Дефолтная политика продукта не меняется.
