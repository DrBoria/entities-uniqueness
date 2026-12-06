# properties / same shape

Two interfaces declare the same eight members with the same canonical types; only
their names differ (`StreamEvent` / `StreamEvents`). The data shape is the
evidence: `properties` scores 1.00, the name adds a little, and the pair clears
the cut.

Expected: one `duplicate` finding on `a.ts` (side A of the pair).

Why it is a duplicate and not a part: the property-name sets are equal, so the
kind is decided by the shape, not by the score.
