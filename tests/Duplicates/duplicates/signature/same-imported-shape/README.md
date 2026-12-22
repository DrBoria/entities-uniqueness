# properties / same imported shape (синтетика — synthetic)

Two classes (`DatabaseClient` / `DatabasePool`) declare the SAME four property
names, the same three method signatures and the same bodies. Three of the four
properties are typed with the single imported declaration `ConnectionOptions`
(`lib/types.ts`); the fourth (`poolSize: number`) is a built-in type.

The shared usage filter removes the three `properties.propertyType`
observations — a type both sides merely import is not a duplicated declaration.
What is left is still a copy: the four property names are declared twice on both
sides, `poolSize` agrees by text, and every behaviour fact (`methods`) agrees.
The pair clears the cut and stays a `duplicate`.

This is the positive control for the sheet next door: the shared usage lowers
the evidence volume, it does not excuse a shape that is declared twice.

Expected: one `duplicate` finding on `a.ts`.
