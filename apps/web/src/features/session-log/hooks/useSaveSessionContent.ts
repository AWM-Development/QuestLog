import { useCallback } from "react";
import { trpc } from "../../../lib/trpc.js";
import type { SaveFn } from "../session-saver.js";

/**
 * Saves a session's text. Goes through the client rather than a mutation hook
 * because the save may outlive the editor that asked for it.
 */
export function useSaveSessionContent(campaignId: string) {
	const utils = trpc.useUtils();

	return useCallback<SaveFn>(
		async (sessionId, content, signal, contentVersion) => {
			await utils.client.session.update.mutate(
				{ id: sessionId, content, contentVersion },
				{ signal },
			);
			// A read already under way holds the older text.
			await utils.session.getById.cancel({ id: sessionId });
			// An answer past the time limit may be older than what was saved since.
			if (!signal.aborted) {
				utils.session.getById.setData(
					{ id: sessionId },
					(old) => old && { ...old, content },
				);
			}
			void utils.session.getById.invalidate({ id: sessionId });
			void utils.session.list.invalidate({ campaignId });
		},
		[utils, campaignId],
	);
}
