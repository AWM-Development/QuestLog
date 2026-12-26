import { Alert } from "@/components/feedback/Alert.js";
import { Modal } from "@/components/overlays/Modal.js";
import { notifySignedIn, onSignedOut } from "@/lib/api-fetch.js";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router";
import { fetchSignedIn } from "../api.js";
import { SignInForm } from "./SignInForm.js";

type Check =
	| { state: "checking" | "signed-in" | "signed-out" }
	| { state: "failed"; reason: string };

/**
 * Renders `children` only for a signed-in visitor. A session that ends later
 * asks for the passphrase over the page, which stays mounted so nothing typed
 * into it is thrown away.
 */
export function RequireSignIn({ children }: { children: ReactNode }) {
	const [check, setCheck] = useState<Check>({ state: "checking" });
	const [sessionEnded, setSessionEnded] = useState(false);
	const location = useLocation();
	const queryClient = useQueryClient();

	const runCheck = useCallback(() => {
		setCheck({ state: "checking" });
		fetchSignedIn().then(
			(signedIn) => setCheck({ state: signedIn ? "signed-in" : "signed-out" }),
			(error: Error) => setCheck({ state: "failed", reason: error.message }),
		);
	}, []);

	useEffect(() => runCheck(), [runCheck]);
	useEffect(() => onSignedOut(() => setSessionEnded(true)), []);

	if (check.state === "checking") {
		return <output>Checking your sign-in…</output>;
	}
	if (check.state === "failed") {
		return (
			<main style={{ padding: "var(--space-8)" }}>
				<Alert title="Couldn't check your sign-in" onRetry={runCheck}>
					{check.reason}
				</Alert>
			</main>
		);
	}
	if (check.state === "signed-out") {
		const wanted = location.pathname + location.search + location.hash;
		return (
			<Navigate to={`/sign-in?next=${encodeURIComponent(wanted)}`} replace />
		);
	}

	function handleSignedIn() {
		setSessionEnded(false);
		notifySignedIn();
		void queryClient.refetchQueries({
			predicate: (query) => query.state.status === "error",
		});
	}

	return (
		<>
			<div style={{ display: "contents" }} inert={sessionEnded}>
				{children}
			</div>
			{sessionEnded && (
				<Modal title="Your session ended" maxWidth={360}>
					<SignInForm onSignedIn={handleSignedIn} />
				</Modal>
			)}
		</>
	);
}
