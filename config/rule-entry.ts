"use strict";

// A RULE'S ENTRY IN A CONFIG: the severity forms ESLint accepts, read the one way
// the index needs — "is this rule live for this path". An entry is either a
// severity (`"error"`, `2`) or a `[severity, ...options]` tuple, and `off`, `0`
// and "no entry" all mean the same thing: this rule is not there.

/** A rule's entry in `config.rules`: a severity, or `[severity, ...options]`. */
const severityOf = (entry: unknown): unknown => (Array.isArray(entry) ? entry[0] : entry);

/** `off`, `0` and "no entry" all mean the same thing: this rule is not there. */
const isOn = (entry: unknown): boolean => {
	const severity = severityOf(entry);
	if (severity === undefined || severity === null) return false;
	if (typeof severity === "number") return severity !== 0;

	return severity !== "off" && severity !== "0";
};

/** A config object or its `rules` map: any non-array, non-null object. */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Whether `rule` is live for a path whose config this is. */
const ruleEnabled = (config: unknown, rule: string): boolean => {
	if (!isRecord(config)) return false;
	const rules = config.rules;
	if (!isRecord(rules)) return false;

	return isOn(rules[rule]);
};

export { isOn, ruleEnabled, severityOf };
