# inheritance / same base

Two classes extend the same base (`FormBase`) and declare the same members; only
their names differ (`CustomerForm` / `CustomerPanel`). `inheritance.base` is a
match for the shared base, and the data shape and the methods agree too.

Neither class extends the other, so the inheritance filter keeps the pair.

Expected: one `duplicate` finding on `a.ts`.
