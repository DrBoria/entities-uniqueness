// The connection settings both demo classes merely USE. One declaration, so two
// properties typed with it are two uses of one type, not two declarations.
export interface ConnectionOptions {
	readonly host: string;
	readonly port: number;
	readonly secure: boolean;
}
