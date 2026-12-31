/**
 * Pluggable storage for uploaded import files.
 * An S3-compatible bucket where one is configured, else the local filesystem.
 */

import fs from "node:fs/promises";
import path from "node:path";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { ValidationError } from "../lib/errors.js";

export interface SaveFileParams {
	/** Logical key for later retrieval (e.g. campaignId/sourceId/filename) */
	storageKey: string;
	content: Buffer;
}

export interface StorageProvider {
	saveFile(params: SaveFileParams): Promise<{ storageKey: string }>;
	getFileBuffer(storageKey: string): Promise<Buffer>;
	deleteFile(storageKey: string): Promise<void>;
}

export interface LocalFilesystemStorageOptions {
	/** Base directory for uploads (e.g. uploads/ or path from env). */
	basePath: string;
}

/**
 * Key for an uploaded source: `campaignId/sourceId` plus the filename's
 * extension when it is a dot followed by 1-10 letters or digits.
 */
export function sourceStorageKey(
	campaignId: string,
	sourceId: string,
	filename: string,
): string {
	const ext = /\.[a-z0-9]{1,10}$/i.exec(filename)?.[0] ?? "";
	return `${campaignId}/${sourceId}${ext}`;
}

/** Resolves a relative storage key to a path inside basePath. */
function resolveStorageKey(basePath: string, storageKey: string): string {
	const base = path.resolve(basePath);
	const fullPath = path.resolve(base, storageKey);
	const relative = path.relative(base, fullPath);
	if (
		path.isAbsolute(storageKey) ||
		relative === "" ||
		relative === ".." ||
		relative.startsWith(`..${path.sep}`) ||
		path.isAbsolute(relative)
	) {
		throw new ValidationError("Storage key must be a path inside storage");
	}
	return fullPath;
}

/** In-memory storage for tests. */
export function createMemoryStorage(): StorageProvider {
	const store = new Map<string, Buffer>();
	const checkKey = (storageKey: string) =>
		resolveStorageKey("/memory-storage", storageKey);
	return {
		async saveFile(params: SaveFileParams): Promise<{ storageKey: string }> {
			checkKey(params.storageKey);
			store.set(params.storageKey, params.content);
			return { storageKey: params.storageKey };
		},
		async getFileBuffer(storageKey: string): Promise<Buffer> {
			checkKey(storageKey);
			const buf = store.get(storageKey);
			if (buf === undefined) throw new Error(`Not found: ${storageKey}`);
			return buf;
		},
		async deleteFile(storageKey: string): Promise<void> {
			checkKey(storageKey);
			store.delete(storageKey);
		},
	};
}

/**
 * Writes files under basePath. storageKey is a relative path (slashes allowed);
 * a key that resolves outside basePath throws ValidationError.
 */
export function createLocalFilesystemStorage(
	options: LocalFilesystemStorageOptions,
): StorageProvider {
	const { basePath } = options;

	return {
		async saveFile(params: SaveFileParams): Promise<{ storageKey: string }> {
			const fullPath = resolveStorageKey(basePath, params.storageKey);
			await fs.mkdir(path.dirname(fullPath), { recursive: true });
			await fs.writeFile(fullPath, params.content);
			return { storageKey: params.storageKey };
		},

		async getFileBuffer(storageKey: string): Promise<Buffer> {
			const fullPath = resolveStorageKey(basePath, storageKey);
			return fs.readFile(fullPath);
		},

		async deleteFile(storageKey: string): Promise<void> {
			const fullPath = resolveStorageKey(basePath, storageKey);
			await fs.rm(fullPath, { force: true });
		},
	};
}

export interface BucketStorageOptions {
	bucket: string;
	client: Pick<S3Client, "send">;
}

/** Objects in an S3-compatible bucket, stored under the storage key itself. */
export function createBucketStorage({
	bucket,
	client,
}: BucketStorageOptions): StorageProvider {
	const objectAt = (storageKey: string) => {
		resolveStorageKey("/bucket-storage", storageKey);
		return { Bucket: bucket, Key: storageKey };
	};
	return {
		async saveFile(params: SaveFileParams): Promise<{ storageKey: string }> {
			await client.send(
				new PutObjectCommand({
					...objectAt(params.storageKey),
					Body: params.content,
				}),
			);
			return { storageKey: params.storageKey };
		},
		async getFileBuffer(storageKey: string): Promise<Buffer> {
			const { Body } = await client.send(
				new GetObjectCommand(objectAt(storageKey)),
			);
			if (Body === undefined) throw new Error(`Not found: ${storageKey}`);
			return Buffer.from(await Body.transformToByteArray());
		},
		async deleteFile(storageKey: string): Promise<void> {
			await client.send(new DeleteObjectCommand(objectAt(storageKey)));
		},
	};
}

/** The settings `fly storage create` puts on an app. */
const BUCKET_SETTINGS = [
	"BUCKET_NAME",
	"AWS_ENDPOINT_URL_S3",
	"AWS_ACCESS_KEY_ID",
	"AWS_SECRET_ACCESS_KEY",
] as const;

/**
 * The provider the environment asks for. `description` is safe to log: it
 * carries no bucket name, address or path.
 */
export function createStorageFromEnv(env: NodeJS.ProcessEnv = process.env): {
	storage: StorageProvider;
	description: "object storage" | "local folder";
} {
	const missing = BUCKET_SETTINGS.filter((name) => !env[name]);
	if (missing.length === BUCKET_SETTINGS.length) {
		return {
			storage: createLocalFilesystemStorage({
				basePath: env.UPLOAD_PATH ?? "uploads",
			}),
			description: "local folder",
		};
	}
	if (missing.length > 0) {
		throw new ValidationError(
			`Object storage is only partly configured. Missing: ${missing.join(", ")}`,
		);
	}

	const [bucket, endpoint, accessKeyId, secretAccessKey] = BUCKET_SETTINGS.map(
		(name) => env[name] as string,
	) as [string, string, string, string];
	const client = new S3Client({
		endpoint,
		region: "auto",
		credentials: { accessKeyId, secretAccessKey },
		// Not every S3-compatible store takes the SDK's default checksums.
		requestChecksumCalculation: "WHEN_REQUIRED",
		responseChecksumValidation: "WHEN_REQUIRED",
	});
	return {
		storage: createBucketStorage({ bucket, client }),
		description: "object storage",
	};
}
