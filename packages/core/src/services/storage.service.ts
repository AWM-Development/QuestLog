/**
 * Pluggable storage for uploaded import files.
 * Local filesystem implementation now; swap for S3/GCS in a later milestone.
 */

import fs from "node:fs/promises";
import path from "node:path";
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
