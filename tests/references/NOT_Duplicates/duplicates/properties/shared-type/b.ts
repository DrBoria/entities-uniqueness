import type { AsyncHandler } from "./lib/types";

export class BannerUploader {
	readonly onSubmit: AsyncHandler;
	readonly onReset: AsyncHandler;
	readonly onCancel: AsyncHandler;
	readonly onValidate: AsyncHandler;
	readonly onLoad: AsyncHandler;
	readonly onUnload: AsyncHandler;
	readonly onFocus: AsyncHandler;
	readonly onBlur: AsyncHandler;
	readonly onChange: AsyncHandler;
	readonly onSaveDraft: AsyncHandler;
	readonly onOpen: AsyncHandler;
	readonly onClose: AsyncHandler;
	readonly onReady: AsyncHandler;
	readonly onError: AsyncHandler;
}
