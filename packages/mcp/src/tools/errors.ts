import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
	AmbiguousEntityError,
	NotFoundError,
	ValidationError,
} from "@questlog/core/lib/errors.js";
import type { z } from "zod";

/**
 * Enforces the cross-field rules that a tool's published `inputSchema` can't
 * carry: the SDK publishes properties only for a plain Zod object (T-240).
 * Call inside `withToolErrors`, before any service call.
 */
export function parseToolInput<Schema extends z.ZodTypeAny>(
	schema: Schema,
	input: unknown,
): z.output<Schema> {
	const result = schema.safeParse(input);
	if (result.success) return result.data;
	throw new ValidationError(
		result.error.issues
			.map(({ path, message }) =>
				path.length > 0 ? `${path.join(".")}: ${message}` : message,
			)
			.join("; "),
	);
}

/**
 * Wraps a tool handler so a thrown `NotFoundError`/`ValidationError`/
 * `AmbiguousEntityError` becomes the structured
 * `{ isError: true, content: [...] }` shape required by
 * `.claude/rules/mcp.md` instead of an exception that kills the MCP
 * connection. Any other error rethrows unchanged.
 */
export function withToolErrors<Args extends unknown[]>(
	handler: (...args: Args) => Promise<CallToolResult>,
): (...args: Args) => Promise<CallToolResult> {
	return async (...args: Args) => {
		try {
			return await handler(...args);
		} catch (error) {
			if (error instanceof NotFoundError) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: JSON.stringify({
								error: { code: "NOT_FOUND", message: error.message },
							}),
						},
					],
				};
			}
			if (error instanceof ValidationError) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: JSON.stringify({
								error: { code: "VALIDATION_ERROR", message: error.message },
							}),
						},
					],
				};
			}
			if (error instanceof AmbiguousEntityError) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: JSON.stringify({
								error: {
									code: "AMBIGUOUS_ENTITY",
									message: error.message,
									candidates: error.candidates,
								},
							}),
						},
					],
				};
			}
			throw error;
		}
	};
}
