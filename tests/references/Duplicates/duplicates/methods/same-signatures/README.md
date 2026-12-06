# methods / same signatures

Two classes declare the same four data members and the same three methods with
identical parameter types and return types; only the class names differ
(`InvoiceRecord` / `InvoiceEntry`). Every `methods.*` rule is a match, so the
behaviour vocabulary agrees on top of the shape.

Expected: one `duplicate` finding on `a.ts`.
