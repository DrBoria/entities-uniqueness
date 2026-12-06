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
