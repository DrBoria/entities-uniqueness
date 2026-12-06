# properties / groupOfDuplicates

Source: `packages/components/molecules` (the components library), taken from an
accept run over `packages/components/molecules`.

- `TableCels/BrandCell.tsx` — `packages/components/molecules/Table/TableCels/BrandCell.tsx:6` (`type TBrandCellProps`)
- `TableCels/NavigationCell.tsx` — `packages/components/molecules/Table/TableCels/NavigationCell.tsx:5` (`type TNavigationCellProps`)
- `TableCels/TextCell.tsx` — `packages/components/molecules/Table/TableCels/TextCell.tsx:5` (`interface TextCellProps`)
- `Table/index.tsx` — `packages/components/molecules/Table/index.tsx:14` (`interface HeaderColumn`)

Four table cells with the same shape: a `text` string, an `align` union of the same
three words, and one or two identifiers of their own (five pairs, properties
0.38–0.52, name 0.08–0.58, confidence 0.35–0.52 — tier extract and one warn).

Expectation: the sheet is ONE finding at `TableCels/BrandCell.tsx:6` — one
`groupOfDuplicates` message whose text lists `HeaderColumn` (`Table/index.tsx:14`),
`TNavigationCellProps` (`TableCels/NavigationCell.tsx:5`) and `TextCellProps`
(`TableCels/TextCell.tsx:5`). The pairs inside the group are not findings of their
own.

Every file is the repository's own, byte for byte, moved to this folder unchanged.
