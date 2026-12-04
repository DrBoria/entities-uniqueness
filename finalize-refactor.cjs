"use strict";

// Second half of the refactor: delete the files whose code moved, and drop the
// logger subpath. Same rules: ts-morph only, no text search/replace on code.

const path = require("node:path");
const fs = require("node:fs");
const { Project } = require("./node_modules/ts-morph");

const ROOT = path.resolve(__dirname, "../..");
const project = new Project({ skipAddingFilesFromTsConfig: true });

const at = (pkg, ...rest) => path.join(ROOT, "packages", pkg, ...rest);

const queueRemoval = (pkg, rel) => {
	const absolute = at(pkg, rel);
	if (!fs.existsSync(absolute)) throw new Error(`missing ${absolute}`);
	project.addSourceFileAtPath(absolute).delete();
	console.log(`queued delete ${pkg}/${rel}`);
};

for (const pkg of ["entities-uniqueness", "component-uniqueness", "utils-uniqueness"]) {
	queueRemoval(pkg, "index/builder.ts");
	queueRemoval(pkg, "index/scope-walk.ts");
}

for (const pkg of ["entities-uniqueness", "component-uniqueness"]) {
	queueRemoval(pkg, "logger/index.ts");
}

// The chain types stay type-only now that `Outcome` joined them.
const uuWorkflow = project.addSourceFileAtPath(at("utils-uniqueness", "index/workflow.ts"));
const chainTypes = uuWorkflow
	.getImportDeclarations()
	.find((declaration) => declaration.getModuleSpecifierValue() === "@md-code/utils/chain" && declaration.getNamedImports().some((named) => named.getName() === "Chain"));
if (chainTypes === undefined) throw new Error("chain type import not found");
chainTypes.setIsTypeOnly(true);
console.log("utils-uniqueness: chain types import is type-only again");

project.saveSync();

for (const pkg of ["entities-uniqueness", "component-uniqueness", "utils-uniqueness"]) {
	for (const rel of ["index/builder.ts", "index/scope-walk.ts"]) {
		if (fs.existsSync(at(pkg, rel))) throw new Error(`still there: ${pkg}/${rel}`);
	}
	console.log(`deleted ${pkg}/index/{builder,scope-walk}.ts`);
}

for (const pkg of ["entities-uniqueness", "component-uniqueness"]) {
	if (fs.existsSync(at(pkg, "logger/index.ts"))) throw new Error(`still there: ${pkg}/logger/index.ts`);
	fs.rmdirSync(at(pkg, "logger"));

	const manifest = at(pkg, "package.json");
	const before = fs.readFileSync(manifest, "utf8");
	const lines = before.split("\n");
	const kept = lines.filter((line) => !line.includes("\"./logger\":"));
	if (kept.length !== lines.length - 1) throw new Error(`logger subpath not found in ${manifest}`);
	fs.writeFileSync(manifest, kept.join("\n"));
	console.log(`deleted ${pkg}/logger/ and its ./logger subpath`);
}
