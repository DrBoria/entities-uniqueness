export class CustomerPanel extends FormBase {
	readonly id: string;
	readonly name: string;
	readonly email: string;

	validate(): boolean {
		return this.email.length > 0;
	}

	describe(): string {
		return `${this.id} ${this.name}`;
	}
}
