type SourceFile = unknown;
type Arch = unknown;
type FileFacts = { candidates: unknown };
type Facts = unknown;
type ObjectLiteral = unknown;
type ResolveContext = unknown;
type Project = unknown;

type FileContext = {
	abs?: string;
	rel: string;
	dir?: string;
	basename?: string;
	sf?: SourceFile;
	repoRoot?: string;
	aliases?: Record<string, string>;
	// The built architecture — present in a full run; the rule runtime
	// also serves plain fact sets (a test, a facet probe) without one.
	arch?: Arch;
	entities?: string[];
	entityCtx?: { present: string[]; candidates: FileFacts["candidates"] } | null;
	facts?: Facts | null;
	repoFiles?: string[];
	// Shared across the run: lets node-level checks report once per folder
	// instead of once per file inside it.
	dedupe?: Map<string, Set<string>>;
	// The object literals a set of code-entity slugs offers ACROSS the project —
	// the lazy resolution's source (only filled when a run has a project).
	objectsFor?: (slugs: readonly string[]) => ObjectLiteral[];
};

// What a per-file scan needs from the run: the resolver's own view of the repo
// (root, aliases, file list — ONE description, `utils/imports`) plus the parsed
// project. Depth and similarity walks take this view.
type ScanContext = ResolveContext & { project: Project };

export type { FileContext, ScanContext };
