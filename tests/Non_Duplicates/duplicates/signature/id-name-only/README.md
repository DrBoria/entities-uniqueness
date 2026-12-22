# properties / id and name only

`UserProfile` declares `{ id, name }`; `UserSummary` declares the same two fields
plus `email` and `createdAt`. The two shared names agree, but two facts keep the
pair under the cut:

- `properties.propertyName` counts one MISMATCH per unpaired name, and there are
  two of them on the larger side;
- the shorter side carries only two properties, so the pair has few observations
  and very little evidence volume — the confidence is low.

No extraction is suggested either: a subset is only reported when the score
clears the cut.

Expected: no finding.
