# properties / groupOfDuplicates

Source: `packages/components/molecules` (the components library), run
`.artifacts/accept/eu` over `packages/components/molecules`.

- `TableCels/BrandCell.tsx` — `packages/components/molecules/Table/TableCels/BrandCell.tsx:6` (`type TBrandCellProps`)
- `TableCels/NavigationCell.tsx` — `packages/components/molecules/Table/TableCels/NavigationCell.tsx:5` (`type TNavigationCellProps`)
- `TableCels/TextCell.tsx` — `packages/components/molecules/Table/TableCels/TextCell.tsx:6` (`interface TextCellProps`)
- `Table/index.tsx` — `packages/components/molecules/Table/index.tsx:14` (`interface HeaderColumn`)

Four table cells with the same shape: a `text` string, an `align` union of the same
three words, and one or two identifiers of their own. The run folds all four into ONE
group (five pairs, properties 0.38–0.52, name 0.08–0.58, confidence 0.35–0.52 — tier
extract and one warn), and reports the two strongest pairs on the cells that own them.
The two other members stay silent: a file reports its best pair, not every pair.

Every file is the repository's own, byte for byte, moved to this folder unchanged.
