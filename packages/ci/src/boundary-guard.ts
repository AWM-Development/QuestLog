// Fails when an app imports another app, a package imports an app, or product
// code imports packages/ci. Same layout as scope-guard.ts.
import { posix } from "node:path";
import ts from "typescript";
import {
	isEntryPoint,
	readFilesAtRef,
	resolveRepoRoot,
} from "./guard-utils.js";

interface Exception {
	/** A path, or a directory ending in "/". */
	from: string;
	specifier: string;
	/** When set, only `import type` of these names. */
	typeOnlyNames?: string[];
}

const APP_ROUTER = {
	specifier: "@questlog/server/routers/_app.js",
	typeOnlyNames: ["AppRouter"],
};

/** Every import allowed across a boundary. */
const EXCEPTIONS: Exception[] = [
	{ from: "apps/web/", ...APP_ROUTER },
	{ from: "apps/observability-dashboard/", ...APP_ROUTER },
	// Boots the real server to test against it (§ T-027).
	{
		from: "apps/mcp-stdio/src/query-lore.e2e.test.ts",
		specifier: "@questlog/server/server.js",
	},
	// A test borrowing the guard tests' Vitest settings for spawned scripts.
	{
		from: "packages/core/src/usage-capture/shift-limits.test.ts",
		specifier: "../../../ci/src/test-setup.js",
	},
];

const REMEDY =
	"Use `import type` if only the AppRouter type is needed, move shared code into a package, or add an exception to boundary-guard.ts in its own PR.";

const TOOLING_PACKAGE = "packages/ci";
const MANIFEST_RE = /^((apps|packages)\/[^/]+)\/package\.json$/;
const SOURCE_RE = /\.[cm]?[jt]sx?$/;
const MODULE_CALLS = new Set([
	"import",
	"require",
	"require.resolve",
	"vi.mock",
	"vi.doMock",
	"vi.importActual",
]);

export interface Import {
	specifier: string;
	line: number;
	/** The names taken by an `import type` / `export type` declaration; undefined for any import that isn't type-only or takes the whole module. */
	typeNames?: string[];
}

function declarationTypeNames(
	node: ts.ImportDeclaration | ts.ExportDeclaration,
): string[] | undefined {
	const clause = ts.isImportDeclaration(node) ? node.importClause : node;
	if (!clause?.isTypeOnly) return undefined;
	const bindings = ts.isImportDeclaration(node)
		? node.importClause?.namedBindings
		: node.exportClause;
	if (ts.isImportDeclaration(node) && node.importClause?.name) return undefined;
	if (!bindings || !("elements" in bindings)) return undefined;
	return bindings.elements.map((e) => (e.propertyName ?? e.name).text);
}

export function importsOf(path: string, source: string): Import[] {
	const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
	const lineAt = (pos: number) =>
		file.getLineAndCharacterOfPosition(pos).line + 1;
	const imports: Import[] = [
		...file.referencedFiles,
		...file.typeReferenceDirectives,
	].map((r) => ({ specifier: r.fileName, line: lineAt(r.pos) }));

	const add = (node: ts.Node | undefined, typeNames?: string[]) => {
		if (node && ts.isStringLiteralLike(node)) {
			imports.push({
				specifier: node.text,
				line: lineAt(node.getStart(file)),
				typeNames,
			});
		}
	};
	const visit = (node: ts.Node) => {
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
			add(node.moduleSpecifier, declarationTypeNames(node));
		} else if (ts.isExternalModuleReference(node)) {
			add(node.expression);
		} else if (ts.isImportTypeNode(node)) {
			if (ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
		} else if (ts.isCallExpression(node)) {
			const callee =
				node.expression.kind === ts.SyntaxKind.ImportKeyword
					? "import"
					: node.expression.getText(file);
			if (MODULE_CALLS.has(callee)) add(node.arguments[0]);
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return imports;
}

interface Workspace {
	dir: string;
	name: string;
}

export interface BoundaryGuardDeps {
	/** Every package.json and source file under apps/ and packages/. */
	files: () => Map<string, string>;
}

export interface BoundaryGuardResult {
	ok: boolean;
	violations: string[];
	filesRead: number;
}

const within = (path: string, dir: string) =>
	path === dir || path.startsWith(`${dir}/`);

function target(
	from: string,
	specifier: string,
	workspaces: Workspace[],
): Workspace | undefined {
	if (specifier.startsWith(".")) {
		const path = posix.join(posix.dirname(from), specifier);
		return workspaces.find((w) => within(path, w.dir));
	}
	return workspaces.find((w) => within(specifier, w.name));
}

const isApp = (w: Workspace) => w.dir.startsWith("apps/");

function brokenRule(from: Workspace, to: Workspace): string | null {
	if (from === to) return null;
	if (isApp(to)) {
		return isApp(from)
			? "an app must not import another app"
			: "a package must not import an app";
	}
	return to.dir === TOOLING_PACKAGE
		? "product code must not import packages/ci"
		: null;
}

function isException(path: string, imported: Import): boolean {
	return EXCEPTIONS.some(
		({ from, specifier, typeOnlyNames }) =>
			(from.endsWith("/") ? path.startsWith(from) : path === from) &&
			imported.specifier === specifier &&
			(!typeOnlyNames ||
				(imported.typeNames?.every((n) => typeOnlyNames.includes(n)) ?? false)),
	);
}

export function runBoundaryGuard(deps: BoundaryGuardDeps): BoundaryGuardResult {
	const files = deps.files();
	const workspaces = [...files].flatMap(([path, content]) => {
		const dir = path.match(MANIFEST_RE)?.[1];
		return dir ? [{ dir, name: JSON.parse(content).name as string }] : [];
	});

	const violations: string[] = [];
	let filesRead = 0;
	for (const [path, content] of files) {
		const from = workspaces.find((w) => within(path, w.dir));
		if (!from || !SOURCE_RE.test(path)) continue;
		filesRead++;
		for (const imported of importsOf(path, content)) {
			const to = target(path, imported.specifier, workspaces);
			const rule = to ? brokenRule(from, to) : null;
			if (rule && !isException(path, imported)) {
				violations.push(
					`${path}:${imported.line} imports "${imported.specifier}": ${rule}. ${REMEDY}`,
				);
			}
		}
	}

	return {
		ok: filesRead > 0 && violations.length === 0,
		violations,
		filesRead,
	};
}

export function boundaryDeps(repoRoot: string): BoundaryGuardDeps {
	return {
		files: () =>
			readFilesAtRef(
				repoRoot,
				"HEAD",
				(path) =>
					MANIFEST_RE.test(path) ||
					(SOURCE_RE.test(path) && /^(apps|packages)\//.test(path)),
			),
	};
}

function printResult(result: BoundaryGuardResult): void {
	for (const violation of result.violations) {
		console.error(`❌ ${violation}`);
	}
	if (result.filesRead === 0) {
		console.error("❌ Boundary guard found no workspace source files.");
	}
	if (result.ok) {
		console.log(
			`✅ Boundary guard passed — ${result.filesRead} files, no forbidden import.`,
		);
	}
}

if (isEntryPoint(import.meta.url)) {
	const result = runBoundaryGuard(boundaryDeps(resolveRepoRoot()));
	printResult(result);
	process.exit(result.ok ? 0 : 1);
}
