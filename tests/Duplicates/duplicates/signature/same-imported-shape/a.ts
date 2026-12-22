import type { ConnectionOptions } from "./lib/types";

export class DatabaseClient {
	readonly connection: ConnectionOptions;
	readonly replica: ConnectionOptions;
	readonly fallback: ConnectionOptions;
	readonly poolSize: number;

	connect(timeoutMs: number): void {
		void timeoutMs;
	}

	disconnect(): void {}

	status(): string {
		return this.connection.host;
	}
}
