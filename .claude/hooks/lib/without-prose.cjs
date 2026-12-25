// Shared by the deny-*.sh hooks.

// Commit messages, PR text and files being written may quote a denied command.
function withoutProse(command) {
	return command
		.replace(
			/(\bgit\b[^\n;&|<]*\bcommit\b[^\n;&|<]*(?:-F ?|--file[ =])-[ \t]*)<<-?[ \t]*(['"])(\w+)\2[ \t]*\n[\s\S]*?\n[ \t]*\3(?=\n|$)/g,
			"$1",
		)
		.replace(
			/((?:^|\s)(?:-m|-b|-t|--message|--body|--title)(?:\s+|=))"\$\(\s*cat\s*<<-?[ \t]*(['"])(\w+)\2[ \t]*\n[\s\S]*?\n[ \t]*\3\s*\)"/g,
			"$1''",
		)
		.replace(
			/\bcat\s*>>?\s*[^\s|;&<]+\s*<<-?[ \t]*(['"])(\w+)\1[ \t]*\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g,
			"cat",
		)
		.replace(
			/\bcat\s*<<-?[ \t]*(['"])(\w+)\1[ \t]*>>?[ \t]*[^\s|;&]+[ \t]*\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g,
			"cat",
		)
		.replace(
			/((?:^|\s)(?:-m|-t|--message|--body|--title)(?:\s+|=))('[^']*'|"(?:\\.|[^"\\$`])*")/g,
			"$1''",
		);
}

module.exports = { withoutProse };
