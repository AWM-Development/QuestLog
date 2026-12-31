import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "../lib/errors.js";
import {
	type StorageProvider,
	createBucketStorage,
	createLocalFilesystemStorage,
	createMemoryStorage,
	createStorageFromEnv,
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

/** Stands in for the S3 client: keeps objects in a Map, with no network. */
function createStandInClient() {
	const objects = new Map<string, Buffer>();
	const send = vi.fn(async (command: unknown) => {
		if (command instanceof PutObjectCommand) {
			const { Bucket, Key, Body } = command.input;
			objects.set(`${Bucket}/${Key}`, Body as Buffer);
			return {};
		}
		if (command instanceof GetObjectCommand) {
			const { Bucket, Key } = command.input;
			const body = objects.get(`${Bucket}/${Key}`);
			if (body === undefined) throw new Error("NoSuchKey");
			return {
				Body: { transformToByteArray: async () => new Uint8Array(body) },
			};
		}
		if (command instanceof DeleteObjectCommand) {
			const { Bucket, Key } = command.input;
			objects.delete(`${Bucket}/${Key}`);
			return {};
		}
		throw new Error("Unexpected command");
	});
	return { objects, send };
}

const createStandInStorage = (client = createStandInClient()) =>
	createBucketStorage({ bucket: "files", client });

const providers: [string, () => StorageProvider][] = [
	["local filesystem", () => createLocalFilesystemStorage({ basePath })],
	["in-memory", () => createMemoryStorage()],
	["bucket", () => createStandInStorage()],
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

describe("bucket storage", () => {
	it("sends the key unchanged to its bucket", async () => {
		const client = createStandInClient();
		await createStandInStorage(client).saveFile({
			storageKey: "camp/src.txt",
			content: Buffer.from("body"),
		});
		expect([...client.objects.keys()]).toEqual(["files/camp/src.txt"]);
	});

	it("makes no call for a refused key", async () => {
		const client = createStandInClient();
		const storage = createStandInStorage(client);
		const content = Buffer.from("new");
		for (const key of ["../other.txt", "/other.txt", "", "."]) {
			await expect(
				storage.saveFile({ storageKey: key, content }),
			).rejects.toBeInstanceOf(ValidationError);
			await expect(storage.getFileBuffer(key)).rejects.toBeInstanceOf(
				ValidationError,
			);
			await expect(storage.deleteFile(key)).rejects.toBeInstanceOf(
				ValidationError,
			);
		}
		expect(client.send).not.toHaveBeenCalled();
	});
});

describe("createStorageFromEnv", () => {
	const settings = {
		BUCKET_NAME: "secret-bucket-value",
		AWS_ENDPOINT_URL_S3: "https://secret-endpoint-value.invalid",
		AWS_ACCESS_KEY_ID: "secret-key-id-value",
		AWS_SECRET_ACCESS_KEY: "secret-access-key-value",
	};
	const names = Object.keys(settings) as (keyof typeof settings)[];

	const refusalOf = (env: NodeJS.ProcessEnv) => {
		try {
			createStorageFromEnv(env);
		} catch (err) {
			expect(err).toBeInstanceOf(ValidationError);
			return (err as Error).message;
		}
		throw new Error("Expected a refusal");
	};

	const expectRefusalNaming = (env: NodeJS.ProcessEnv, missing: string[]) => {
		const message = refusalOf(env);
		expect(names.filter((name) => message.includes(name))).toEqual(missing);
		for (const value of Object.values(settings)) {
			expect(message).not.toContain(value);
		}
	};

	it("uses the bucket when all four are set", async () => {
		const send = vi
			.spyOn(S3Client.prototype, "send")
			.mockImplementation(async () => ({}));
		try {
			const { storage, description } = createStorageFromEnv(settings);
			await storage.saveFile({
				storageKey: "camp/src.txt",
				content: Buffer.from("body"),
			});

			expect(description).toBe("object storage");
			expect(send).toHaveBeenCalledTimes(1);
			const [command] = send.mock.calls[0] as unknown as [PutObjectCommand];
			expect(command).toBeInstanceOf(PutObjectCommand);
			expect(command.input).toMatchObject({
				Bucket: settings.BUCKET_NAME,
				Key: "camp/src.txt",
			});
			const { config } = send.mock.contexts[0] as S3Client;
			expect((await config.endpoint?.())?.hostname).toBe(
				new URL(settings.AWS_ENDPOINT_URL_S3).hostname,
			);
			expect(await config.credentials()).toMatchObject({
				accessKeyId: settings.AWS_ACCESS_KEY_ID,
				secretAccessKey: settings.AWS_SECRET_ACCESS_KEY,
			});
		} finally {
			send.mockRestore();
		}
	});

	it("uses the local folder under UPLOAD_PATH when none are set", async () => {
		const { storage, description } = createStorageFromEnv({
			UPLOAD_PATH: basePath,
		});
		await storage.saveFile({
			storageKey: "camp/src.txt",
			content: Buffer.from("body"),
		});

		expect(description).toBe("local folder");
		expect(
			await fs.readFile(path.join(basePath, "camp/src.txt"), "utf-8"),
		).toBe("body");
	});

	it("treats four empty settings as none", () => {
		const empty = Object.fromEntries(names.map((name) => [name, ""]));
		expect(createStorageFromEnv(empty).description).toBe("local folder");
	});

	it.each(names)("refuses to start without %s", (name) => {
		const { [name]: _, ...rest } = settings;
		expectRefusalNaming(rest, [name]);
	});

	it.each(names)("counts an empty %s as missing", (name) => {
		expectRefusalNaming({ ...settings, [name]: "" }, [name]);
	});

	it("names every missing setting", () => {
		expectRefusalNaming({ BUCKET_NAME: settings.BUCKET_NAME }, names.slice(1));
	});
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
