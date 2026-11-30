"use strict";

// Public entry for the interactive overview (`--overview`).
//
//   const { collectOverviewData, writeOverview } = require("./report/user-report");
//   const written = writeOverview(collectOverviewData({ comp, repoRoot, config }), "reports/entities-overview.html");
//
// The payload is plain JSON; the presentation is the React app in ./src,
// compiled on demand by ./build/bundle.js and inlined by ./html/shell.js.

import * as path from "node:path";
import * as fs from "node:fs";

import { collectOverviewData } from "./data/collect";
import { renderHtml, renderHtmlParts } from "./html/shell";

const renderOverview = (data) => renderHtml(data);

// Write the overview and return the path plus its size, so the CLI can say one
// line about a file the reader is about to open.
//
// ONE WRITE PER PIECE, STRAIGHT TO THE DESCRIPTOR. `writeFileSync(renderOverview(data))`
// asked for the whole page as a string — a second copy of the payload, report-sized —
// and held it while the file was written. The shell hands the page over in pieces
// (html/shell, renderHtmlParts), so the largest string alive here is one record and the
// bytes of the page are only ever on their way to disk. Still synchronous: callers are
// a CLI and the rule's exit hook, and neither can wait for a stream to drain.
const writeOverview = (data, outPath) => {
	const abs = path.resolve(outPath);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	const fd = fs.openSync(abs, "w");
	try {
		for (const part of renderHtmlParts(data)) if (part.length > 0) fs.writeSync(fd, part);
	} finally {
		fs.closeSync(fd);
	}

	return { path: abs, bytes: fs.statSync(abs).size };
};

export { collectOverviewData, renderOverview, writeOverview };
