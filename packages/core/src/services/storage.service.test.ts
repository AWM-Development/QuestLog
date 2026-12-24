import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ValidationError } from "../lib/errors.js";
import {
	type StorageProvider,
	createLocalFilesystemStorage,
	createMemoryStorage,
	sourceStorageKey,
} from "./storage.service.js";

describe("sourceStorageKey", () => {
	const keyFor = (filename: string) =>
		sourceStorageKey("camp", "src", filename);

	it.each([
		["notes.txt", "camp/src.txt"],
		["archive.tar.gz", "camp/src.gz"],
		["Map.PDF", "camp/src.PDF"],
		["folder/sub/notes.md", "camp/src.md"],
		["..\\..\\notes.md", "camp/src.md"],
		["../../notes.docx", "camp/src.docx"],
		["a.abcdefghij", "camp/src.abcdefghij"],
	])("keeps only a plain extension of %s", (filename, expected) => {
		expect(keyFor(filename)).toBe(expected);
	});

	it.each([
		"README",
		"trailing.",
		"..",
		"a.abcdefghijk",
		"a.t-t",
		"a.t t",
		"a.b/c",
		"a./..",
		"a.txt\n",
	])("uses no extension for %j", (filename) => {
		expect(keyFor(filename)).toBe("camp/src");
	});
});

let root: string;
let basePath: string;

beforeEach(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), "questlog-storage-"));
	basePath = path.join(root, "uploads");
	await fs.mkdir(basePath);
});

afterEach(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

const providers: [string, () => StorageProvider][] = [
	["local filesystem", () => createLocalFilesystemStorage({ basePath })],
	["in-memory", () => createMemoryStorage()],
];

describe.each(providers)("%s storage keys", (_name, create) => {
	const outsideKeys = (): [string, string][] => [
		["an absolute path", path.join(root, "other.txt")],
		["a parent segment", "../other.txt"],
		["a nested parent segment", "camp/../../other.txt"],
		["a sibling sharing the prefix", "../uploads-other/file.txt"],
		["the parent directory", ".."],
		["the base directory", "."],
		["an empty key", ""],
	];
	const methods: [
		string,
		(s: StorageProvider, key: string) => Promise<unknown>,
	][] = [
		[
			"saveFile",
			(s, storageKey) =>
				s.saveFile({ storageKey, content: Buffer.from("new") }),
		],
		["getFileBuffer", (s, key) => s.getFileBuffer(key)],
		["deleteFile", (s, key) => s.deleteFile(key)],
	];

	describe.each(methods)("%s", (_method, call) => {
		it("throws ValidationError for keys that resolve outside the base", async () => {
			const sibling = path.join(root, "uploads-other");
			await fs.mkdir(sibling);
			const files = [
				path.join(root, "other.txt"),
				path.join(sibling, "file.txt"),
			];
			for (const file of files) await fs.writeFile(file, "original");

			for (const [label, key] of outsideKeys()) {
				await expect(call(create(), key), label).rejects.toBeInstanceOf(
					ValidationError,
				);
			}

			for (const file of files) {
				expect(await fs.readFile(file, "utf-8")).toBe("original");
			}
		});
	});

	it.each(["camp/src/My notes..v2.txt", "camp/src/..draft.md", "camp/src.txt"])(
		"saves, reads and deletes %s",
		async (storageKey) => {
			const storage = create();
			await storage.saveFile({ storageKey, content: Buffer.from("body") });
			expect((await storage.getFileBuffer(storageKey)).toString()).toBe("body");
			await storage.deleteFile(storageKey);
			await expect(storage.getFileBuffer(storageKey)).rejects.toThrow();
		},
	);
});

describe("local filesystem storage with existing files", () => {
	it.each(["camp/src/Session 1.txt", "camp/src.txt"])(
		"reads and deletes %s",
		async (storageKey) => {
			const file = path.join(basePath, storageKey);
			await fs.mkdir(path.dirname(file), { recursive: true });
			await fs.writeFile(file, "stored");
			const storage = createLocalFilesystemStorage({ basePath });

			expect((await storage.getFileBuffer(storageKey)).toString()).toBe(
				"stored",
			);
			await storage.deleteFile(storageKey);
			await expect(fs.access(file)).rejects.toThrow();
		},
	);

	it("accepts a relative base path", async () => {
		const storage = createLocalFilesystemStorage({
			basePath: path.relative(process.cwd(), basePath),
		});
		await storage.saveFile({
			storageKey: "camp/src.txt",
			content: Buffer.from("body"),
		});
		expect(
			await fs.readFile(path.join(basePath, "camp/src.txt"), "utf-8"),
		).toBe("body");
	});
});
