# Index/stale-cache

Source: the EU sheet `Duplicates/duplicates/methods/same-signatures` (the two
classes `InvoiceRecord` / `InvoiceEntry`), plus a cache shipped inside the sheet
folder at `node_modules/.cache/md-code/index.sqlite`. The cache is written with
an older schema: its `edges` table has no `dst_file_id` column and its
`run_meta.schema_hash` is the bogus value `bogus`.

What this sheet proves: the core owns the schema — a cache whose schema hash
differs from the current DDL is removed and rebuilt inside the run folder
instead of failing every query; the run reports the expected finding and the
error stream carries no `no such column`.

Document line: §2.1 (the cache of `<root>/node_modules/.cache/md-code/`: the
schema is owned by the core and a mismatching cache is rebuilt).
