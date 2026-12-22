// A callback type both demo classes merely USE. It has one declaration, so two
// properties typed with it are two uses of one type, not two declarations.
export interface AsyncHandler {
	(payload: string): Promise<void>;
}
