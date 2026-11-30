"use strict";

// MATCH RECORDS LIVE ON DISK, NOT IN THE HEAP.
//
// A lint run visits every file once, so the rule's pairs are ACCUMULATED until the
// page is written. On the project that motivated this (10 320 files, ~120 000 scored
// pairs) that map was the page's own peak: every match object, its decision, its two
// sides, held from the first file to the last, and then copied once more on the way
// into the report layer.
//
// A spool is the same list with ONE record in memory: each match is written as one
// JSON line the moment it is scored, and the reader hands the records back one at a
// time. Two readers are offered, because the page needs both shapes:
//
//   * `read()` — sequential, what a pass over every record wants (the first pass
//     that collects the entities a pair refers to);
//   * `line(index)` — one record by index, in any order, because the page SORTS its
//     findings by confidence while the pairs keep the order they were scored in.
//     The index is a byte offset taken at write time, so the record is never
//     located by scanning.
//
// The file belongs to its caller: `remove()` is the only thing that deletes it, and
// nothing here decides when a run is over.

import * as fs from "node:fs";

/** How much of the file one read takes; a record larger than this is still read whole. */
const READ_CHUNK = 1024 * 1024;

type SpoolRecord = Record<string, unknown>;

type MatchSpool = {
	// The file this spool writes to.
	path: string;
	// One record, one line. Returns the index the record can be read back by.
	append: (record: SpoolRecord) => number;
	// How many records were written so far.
	count: () => number;
	// Bytes of JSON written so far: the size the page's data has while it is still on
	// disk, which is what a run reports instead of a heap number it cannot see.
	bytes: () => number;
	// Every record, in write order, parsed one at a time.
	read: () => Generator<SpoolRecord>;
	// The record at `index`, or null when the spool has no such record. Reads that
	// record's bytes only.
	line: (index: number) => SpoolRecord | null;
	close: () => void;
	remove: () => void;
};

/**
 * A spool over `file`. The file is created (truncated) here and kept open for
 * appends, so a flush is the operating system's business and a run that dies leaves
 * behind every record it had already scored.
 */
const createSpool = (file: string): MatchSpool => {
	const handle = fs.openSync(file, "w");
	const offsets: number[] = [];
	const lengths: number[] = [];
	let bytes = 0;
	let closed = false;

	return {
		path: file,
		append: (record) => {
			const line = `${JSON.stringify(record)}\n`;
			// BYTES, not characters: the offsets are file offsets, and a record with one
			// non-ASCII character in it (a dash, an arrow) is longer on disk than in the
			// string, so a character offset would land in the middle of a record later.
			const size = Buffer.byteLength(line);
			fs.writeSync(handle, line);
			offsets.push(bytes);
			lengths.push(size);
			bytes += size;

			return offsets.length - 1;
		},
		count: () => offsets.length,
		bytes: () => bytes,
		read: function* read(): Generator<SpoolRecord> {
			const reader = fs.openSync(file, "r");
			const buffer = Buffer.alloc(READ_CHUNK);
			let rest = Buffer.alloc(0);
			try {
				for (;;) {
					const read = fs.readSync(reader, buffer, 0, buffer.length, null);
					if (read === 0) break;
					const chunk = rest.length === 0 ? buffer.subarray(0, read) : Buffer.concat([rest, buffer.subarray(0, read)]);
					let from = 0;
					for (let at = 0; at < chunk.length; at += 1) {
						if (chunk[at] !== 0x0a) continue;
						const text = chunk.subarray(from, at).toString("utf8");
						from = at + 1;
						if (text.length > 0) yield JSON.parse(text);
					}
					// A record is only parsed once its newline has been read, so a chunk
					// boundary can never cut one in half.
					rest = Buffer.from(chunk.subarray(from));
				}
				const tail = rest.toString("utf8");
				if (tail.trim().length > 0) yield JSON.parse(tail);
			} finally {
				fs.closeSync(reader);
			}
		},
		line: (index) => {
			const offset = offsets[index];
			const length = lengths[index];
			if (offset === undefined || length === undefined) return null;
			const reader = fs.openSync(file, "r");
			try {
				const buffer = Buffer.allocUnsafe(length);
				let got = 0;
				while (got < length) {
					const step = fs.readSync(reader, buffer, got, length - got, offset + got);
					if (step === 0) break;
					got += step;
				}

				return JSON.parse(buffer.subarray(0, got).toString("utf8"));
			} finally {
				fs.closeSync(reader);
			}
		},
		close: () => {
			if (closed) return;
			closed = true;
			fs.closeSync(handle);
		},
		remove: () => {
			try {
				if (!closed) fs.closeSync(handle);
				closed = true;
			} catch {
				// A spool that is already closed is a spool whose data landed: nothing to say.
			}
			fs.rmSync(file, { force: true });
		},
	};
};

export { createSpool, READ_CHUNK };
export type { MatchSpool, SpoolRecord };
