# values / same enum

Two enums list the same six members with the same string values; only the enum
names differ (`ShipmentKind` / `ShipmentKinds`). Every `values.setMember` is a
match, the members are also the entity's properties (same names, same
initialiser text), so both categories agree.

Expected: one `duplicate` finding on `a.ts`.

The member sets are equal, so the kind is `duplicate`, not `duplicatedPart`.
