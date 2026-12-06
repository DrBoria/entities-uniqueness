# properties / shared type (синтетика — synthetic)

Two classes (`LedgerExporter` / `BannerUploader`) declare the same fourteen
callback names, and EVERY one of those properties is typed with the single
imported declaration `AsyncHandler` (`lib/types.ts`).

This is the boundary the shared-usage rule draws:

- the property NAMES are declared on both sides, so `properties.propertyName`
  still compares them;
- the property TYPES are one imported declaration, so `properties.propertyType`
  observes `notApplicable` for every shared name — using a type is not
  declaring it. The engine drops those observations from the category score and
  from the evidence volume, and the remaining name agreement is not enough to
  clear the cut.

The pair is deliberately built so it IS a finding without the rule: every type
text is identical, so the type observations used to add 56 units of volume and
the score reached the cut. With the rule the verdict is far below it — this
sheet fails (a finding appears) if the `notApplicable` branch is changed to
`match`.

Expected: no finding.
