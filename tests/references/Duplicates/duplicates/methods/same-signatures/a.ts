export class InvoiceRecord {
	readonly id: string;
	readonly total: number;
	readonly currency: string;
	readonly issuedAt: number;

	withTotal(total: number): number {
		return total + this.issuedAt;
	}

	currencyCode(): string {
		return this.currency.toUpperCase();
	}

	describe(): string {
		return `${this.id} ${this.total}`;
	}
}
