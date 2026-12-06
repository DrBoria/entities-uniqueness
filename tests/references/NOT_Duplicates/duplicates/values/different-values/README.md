# values / different values

Two object literals declare the same four fields with the same canonical types
(`host: string`, `port: number`, `retries: number`, `poolSize: number`) and
different literals.

Why the sheet is here and what it proves: the model has NO veto and no fast path,
so the shape still agrees and the pair is a finding (score 0.53). What the
disagreeing values change is the KIND — `values.leaf` is a mismatch at every
path, so the pair is `duplicatedPart`, never `duplicate`: the two literals share
a shape, not a content. A copy that had kept the same literals would be reported
as a `duplicate`.

Expected: one `duplicatedPart` finding on `a.ts` (the shape clears the cut; the
values themselves decide the kind and the sentence).
