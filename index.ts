"use strict";

// The package barrel: the rule, the rule map, the ESLint plugin object, and the
// option type. Everything else is reachable by its own subpath.

export { plugin, rule, rules } from "./rules";
export type { EntityUniquenessOptions } from "./config/defaults";
