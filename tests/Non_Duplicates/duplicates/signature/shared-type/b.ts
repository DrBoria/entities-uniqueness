import type { AsyncHandler } from "./lib/types";

export class BannerUploader {
	readonly onSubmit: AsyncHandler | null;
	readonly onReset: AsyncHandler | null;
	readonly onCancel: AsyncHandler | null;
	readonly onValidate: AsyncHandler | null;
	readonly onLoad: AsyncHandler | null;
	readonly onUnload: AsyncHandler | null;
	readonly onFocus: AsyncHandler | null;
	readonly onBlur: AsyncHandler | null;
	readonly onChange: AsyncHandler | null;
	readonly onSaveDraft: AsyncHandler | null;
	readonly onOpen: AsyncHandler | null;
	readonly onClose: AsyncHandler | null;
	readonly onReady: AsyncHandler | null;
	readonly onError: AsyncHandler | null;
}
