# methods / duplicates (not flagged)

Source: Jabberwock (`apps/Jabberwock/packages/vscode-shim`).

- `TextEditor.ts` — `apps/Jabberwock/packages/vscode-shim/src/interfaces/editor.ts:25`
  (`export interface TextEditor`)
- `TextEditorEdit.ts` — `apps/Jabberwock/packages/vscode-shim/src/interfaces/editor.ts:46`
  (`export interface TextEditorEdit`)

Why silent: the two neighbours are close by name and role — `TextEditorEdit` is
the builder handed to `TextEditor.edit` — but they share no method name and no
member: `TextEditor` declares `edit`/`insertSnippet`/`setDecorations`/
`revealRange`/`show`/`hide`, `TextEditorEdit` declares `replace`/`insert`/
`delete`/`setEndOfLine`. The run prints nothing (no finding, no partial): a
similar name alone is not a duplicate.

Previously this sheet held `TextDocument` next to an unrelated `Disposable`
(which tested nothing); both files are now the repository's own, byte-for-byte.
