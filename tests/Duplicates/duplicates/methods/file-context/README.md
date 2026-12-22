# methods · file-context

The compact form of the `duplicates.md` `<!-- Entity -->` example: the same
member set written once as a type literal and once as an interface, with seven
members.

| sheet file | entity |
| --- | --- |
| `a.ts` | `FileContext` — one `type` literal with the seven members |
| `b.ts` | `FileContext` — one `interface` with the same seven members |

What it proves: the entity normalizer gives an interface and a type literal
with the same members ONE shape (equivalence, §2.6), so the EU `methods`
projection sees the same seven members in both declarations; the pair is a
duplicate and the CLI prints confidence **0.55** (two decimals).

Expected: `a.ts:1:duplicate` (severity error, confidence 0.55).
