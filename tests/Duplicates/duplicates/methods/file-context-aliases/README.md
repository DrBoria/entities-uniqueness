# methods · file-context-aliases

The `duplicates.md` `<!-- Entity -->` example with type aliases: the same
member set written once as a type literal and once through a chain of type
aliases (`_Opt<string>`, `_R<string, string>`, `_F<_B5>`).

| sheet file | entity |
| --- | --- |
| `a.ts` | `FileContext` — one `type` literal with the members |
| `canon/b.ts` | `FileContext` — the alias chain `_B0.._B5` unfolded through `_F` |

What it proves: the entity codec resolves a member's type through the checker,
so the alias chain unfolds to the same member set as the literal.

No `expected.json`: the caller runs the sheet and records the output.
