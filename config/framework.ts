"use strict";

// packages/entities-uniqueness/config/framework.ts — the framework resolver choice (§1.6).
//
// EU reads entities, not markup: it compares class and object members through
// the type-level IR, so no markup adapter and no framework table is needed —
// the framework list is empty (§1.6: "UU does not read markup").

/**
 * The framework resolvers the product uses (§1.6): EU has none — it never
 * reads a framework's markup, so there is nothing to select.
 */
export const euFrameworkResolvers = (): readonly Record<string, unknown>[] => [];
