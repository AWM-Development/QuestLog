import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** A throwaway repo. `commit` writes the files (null deletes one) and returns the commit's sha. */
export function gitFixture() {
	const dir = mkdtempSync(join(tmpdir(), "guard-fixture-"));
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
			{ cwd: dir, encoding: "utf-8", stdio: "pipe" },
		);
	git("init", "-q");
	return {
		dir,
		commit(files: Record<string, string | null>): string {
			for (const [path, content] of Object.entries(files)) {
				if (content === null) {
					rmSync(join(dir, path));
					continue;
				}
				mkdirSync(dirname(join(dir, path)), { recursive: true });
				writeFileSync(join(dir, path), content);
			}
			git("add", "-A");
			git("commit", "-qm", "c", "--allow-empty");
			return git("rev-parse", "HEAD").trim();
		},
		remove: () => rmSync(dir, { recursive: true, force: true }),
	};
}
