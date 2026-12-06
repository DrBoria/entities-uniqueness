"use strict";

// The scope of the rule, in two answers and nothing else:
//
//   lintedFiles — what ESLint lints under a folder (ESLint's own list);
//   scopeOf     — the subset the rule is switched on for, as the manifest wants.
//
// No walker, no probe file, no folder or extension list lives behind this barrel:
// the project's ESLint config is the only policy.

import { folderEntriesOf, filesOfFolder } from "./canon";
import { lintedFiles } from "./linted";
import { scopeOf } from "./rules";
import type { ScopeEntry } from "./rules";

export { filesOfFolder, folderEntriesOf, lintedFiles, scopeOf, type ScopeEntry };
