import { readFileSync } from "node:fs";
import { join } from "node:path";

const SHA = /^[0-9a-f]{40}$/;

// The commit an image is built from, or "" if that can't be told. Read from the
// files of .git that .dockerignore lets through: the build image has no git.
export function resolveCommit({ buildArg, gitDir }) {
	if (buildArg) return SHA.test(buildArg) ? buildArg : "";
	const read = (path) => {
		try {
			return readFileSync(join(gitDir, path), "utf-8").trim();
		} catch {
			return "";
		}
	};
	const head = read("HEAD");
	const ref = head.match(/^ref: (.+)$/)?.[1];
	const sha = ref
		? read(ref) ||
			read("packed-refs")
				.split("\n")
				.find((line) => line.endsWith(` ${ref}`))
				?.split(" ")[0]
		: head;
	return SHA.test(sha ?? "") ? sha : "";
}
