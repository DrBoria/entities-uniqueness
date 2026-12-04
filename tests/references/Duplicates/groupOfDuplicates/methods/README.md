# methods / groupOfDuplicates

Source: `apps/md-search/src/MatchesView`, run `.artifacts/accept/eu` over
`apps/md-search/src`.

- `FileNode.ts` — `apps/md-search/src/MatchesView/FileNode.ts:21` (`class FileNode extends TreeNode<FileNodeProps>`)
- `LeafTreeItemNode.ts` — `apps/md-search/src/MatchesView/LeafTreeItemNode.ts:7` (`class LeafTreeItemNode extends TreeNode<LeafTreeItemNodeProps>`)
- `MatchNode.ts` — `apps/md-search/src/MatchesView/MatchNode.ts:19` (`class MatchNode extends TreeNode<MatchNodeProps>`)
- `WorkspaceFolderNode.ts` — `apps/md-search/src/MatchesView/WorkspaceFolderNode.ts:16` (`class WorkspaceFolderNode extends TreeNode<WorkspaceFolderNodeProps>`)

One tree of four node classes: every class extends `TreeNode` with its own props
interface, and the four implement the same `getChildren`/`describe`/`compare` set.
The run folds them into ONE group of four (methods and signature 0.58–0.81,
inheritance 1.00 within a pair, name 0.30–0.80, tier extract) and reports a
`duplicate` on every one of the four.

Every file is the repository's own, byte for byte, moved to this folder unchanged.
