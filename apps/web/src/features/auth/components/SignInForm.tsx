import { Button } from "@/components/buttons/Button.js";
import { Alert } from "@/components/feedback/Alert.js";
import { FormField } from "@/components/inputs/FormField.js";
import { Input } from "@/components/inputs/Input.js";
import { type SubmitEvent, useState } from "react";
import { signIn } from "../api.js";

export function SignInForm({ onSignedIn }: { onSignedIn: () => void }) {
	const [passphrase, setPassphrase] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		setPending(true);
		setError(null);
		try {
			await signIn(passphrase);
		} catch (err) {
			setError((err as Error).message);
			setPending(false);
			return;
		}
		onSignedIn();
	}

	return (
		<form
			onSubmit={handleSubmit}
			style={{
				display: "flex",
				flexDirection: "column",
				gap: "var(--space-4)",
			}}
		>
			<FormField label="Passphrase">
				<Input
					type="password"
					autoComplete="current-password"
					value={passphrase}
					onChange={(e) => setPassphrase(e.target.value)}
					style={{ width: "100%", boxSizing: "border-box" }}
				/>
			</FormField>
			{error && <Alert layout="inline">{error}</Alert>}
			<Button
				type="submit"
				variant="accent"
				loading={pending}
				disabled={!passphrase}
			>
				Sign in
			</Button>
		</form>
	);
}
