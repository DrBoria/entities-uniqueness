// A second linted source outside `src/`: the scope is every file the config
// lists, not a folder the tool picked.
export interface Size {
	readonly width: number;
	readonly height: number;
}
