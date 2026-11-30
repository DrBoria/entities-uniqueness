"use strict";

// The HTML shell. It inlines the compiled React bundle and the JSON payload into
// ONE file, so the overview can be written anywhere and opened straight from
// disk — no server, no network, no sidecar files.

import { getBundle } from "@md-code/entities-uniqueness/report/user-report/build/bundle";

const escapeForScript = (text) => String(text).replace(/<\/script/gi, "<\\/script");

// THE PAYLOAD IS WRITTEN IN PIECES, NOT AS ONE STRING. `JSON.stringify(data)` is a
// string the size of the whole report — 24.8 MB on the project that motivated this —
// held beside the data it was made from, and the peak of the two is what the tool died
// of. The payload is a flat object whose big members are arrays of independent records,
// so each record is serialized on its own and handed to the writer, and the page is
// never one string. The bytes are the SAME bytes `renderHtml` produces: same keys in
// the same order, no spaces, `undefined` members skipped exactly as JSON.stringify
// skips them — which is what the parity test in this package holds us to.
function* jsonChunks(value) {
	if (Array.isArray(value)) {
		yield "[";
		for (let i = 0; i < value.length; i += 1) {
			if (i > 0) yield ",";
			// An element JSON cannot express is `null` inside an array, exactly as
			// `JSON.stringify` writes it.
			yield* jsonChunks(value[i] === undefined ? null : value[i]);
		}
		yield "]";

		return;
	}
	if (value !== null && typeof value === "object") {
		// A value with its own `toJSON` is a leaf: the page holds plain JSON, and a Date
		// or a typed record must serialize the way `JSON.stringify` would.
		if (typeof (value as { toJSON?: unknown }).toJSON === "function") {
			yield JSON.stringify(value);

			return;
		}
		yield "{";
		let first = true;
		for (const key of Object.keys(value)) {
			// A key JSON cannot express is omitted, exactly as `JSON.stringify` omits it.
			if (value[key] === undefined) continue;
			yield first ? `${JSON.stringify(key)}:` : `,${JSON.stringify(key)}:`;
			first = false;
			yield* jsonChunks(value[key]);
		}
		yield "}";

		return;
	}
	const text = JSON.stringify(value);
	yield text === undefined ? "null" : text;
}

// The page, piece by piece: the head, the payload (one escaped piece per record; a
// `</script` can only occur inside a piece, never across two), the bundle, the tail.
function* renderHtmlParts(data) {
	const js = escapeForScript(getBundle());
	yield `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Entities uniqueness — ${data.meta.repoName}</title>
</head>
<body>
<div id="root"></div>
<script type="application/json" id="utils-data">`;
	for (const chunk of jsonChunks(data)) yield escapeForScript(chunk);
	yield `</script>
<script>${js}</script>
</body>
</html>
`;
}

// The whole page as one string: the caller that has nowhere to stream to (a test, a
// preview) still asks for it, and the bytes are the pieces joined.
const renderHtml = (data) => [...renderHtmlParts(data)].join("");

export { renderHtml, renderHtmlParts, jsonChunks };
