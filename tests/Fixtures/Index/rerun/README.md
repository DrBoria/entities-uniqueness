# Index/rerun

Source: the EU sheet `Duplicates/duplicates/methods/same-signatures` — the two
classes `InvoiceRecord` (`a.ts`) and `InvoiceEntry` (`b.ts`) with the same four
data members and three methods, copied byte for byte.

What this sheet proves: the sheet is linted twice in the SAME working folder on
the second pass (the runner's `rerun` hook); the second pass reports exactly the
same findings as the first — the first pass wrote the index, the second reuses
it (`CACHE_HIT`).

Document line: §1.4 step 3 (`CACHE_HIT`), §3.2 (`planNamespaceInvalidation`).
