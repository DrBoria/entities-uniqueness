type SourceFile = unknown;
type Arch = unknown;
type FileFacts = { candidates: unknown };
type Facts = unknown;
type ObjectLiteral = unknown;
type ResolveContext = unknown;
type Project = unknown;

type _P<T> = { [K in keyof T]: T[K] };
type _R<T extends keyof any, V> = Record<T, V>;
type _M<K, V> = Map<K, V>;
type _S<V> = Set<V>;
type _A<T> = Array<T>;
type _RA<T> = ReadonlyArray<T>;
type _N = null;
type _U = undefined;

type _Fn<Args extends _RA<unknown>, Ret> = (..._: Args) => Ret;

type _Opt<T> = T | _U;
type _Nul<T> = T | _N;

type _EC<
	P extends _A<string> = _A<string>,
	C extends FileFacts["candidates"] = FileFacts["candidates"],
> = _Nul<{
	present: P;
	candidates: C;
}>;

interface _B0 {
	rel: string;
}

interface _B1 extends _B0 {
	abs?: _Opt<string>;
	dir?: _Opt<string>;
	basename?: _Opt<string>;
}

interface _B2 extends _B1 {
	sf?: _Opt<SourceFile>;
	repoRoot?: _Opt<string>;
	aliases?: _Opt<_R<string, string>>;
}

interface _B3 extends _B2 {
	arch?: _Opt<Arch>;
	entities?: _Opt<_A<string>>;
	entityCtx?: _Opt<_EC>;
}

interface _B4 extends _B3 {
	facts?: _Opt<_Nul<Facts>>;
	repoFiles?: _Opt<_A<string>>;
	dedupe?: _Opt<_M<string, _S<string>>>;
}

interface _B5 extends _B4 {
	objectsFor?: _Opt<_Fn<[_RA<string>], _A<ObjectLiteral>>>;
}

type _F<T> = T extends infer U ? _P<U> : never;

type FileContext = _F<_B5>;

interface _RCBase {
	// Зависит от определения ResolveContext в вашем модуле;
	// при пересечении с { project: Project } сохраняет эквивалентность.
}

type _SC<R, P> = R & { project: P };

type ScanContext = _F<_SC<ResolveContext, Project>>;

export type { FileContext, ScanContext };
