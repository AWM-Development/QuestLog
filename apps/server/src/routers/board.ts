import { boardService } from "@questlog/core/services/board.service.js";
import { procedure, router, withErrorHandling } from "../trpc.js";

/**
 * Read-only router over the live pipeline state — ticket files on `develop`
 * or GitHub issues, per `budget.json`'s `ticketSource` — read server-side
 * with a short in-memory cache (see `board.service.ts`).
 */
export const boardRouter = router({
	/** Every ticket card, in all six columns. */
	list: procedure.query(() => withErrorHandling(() => boardService.list())),
});
