import { useNavigate, useSearchParams } from "react-router";
import { SignInForm } from "../components/SignInForm.js";
import { safeReturnPath } from "../return-path.js";

export function SignInPage() {
	const [searchParams] = useSearchParams();
	const navigate = useNavigate();

	return (
		<main
			style={{
				minHeight: "100vh",
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				padding: "var(--space-4)",
				backgroundColor: "var(--bg-void)",
				color: "var(--text-primary)",
				fontFamily: "var(--font-body)",
			}}
		>
			<div
				style={{
					width: "100%",
					maxWidth: "360px",
					backgroundColor: "var(--bg-elevated)",
					borderRadius: "var(--r-lg)",
					padding: "var(--space-8)",
				}}
			>
				<h1
					style={{
						fontFamily: "var(--font-display)",
						fontSize: "1.25rem",
						fontWeight: 700,
						marginBottom: "var(--space-6)",
					}}
				>
					Sign in to QuestLog
				</h1>
				<SignInForm
					onSignedIn={() =>
						void navigate(safeReturnPath(searchParams.get("next")), {
							replace: true,
						})
					}
				/>
			</div>
		</main>
	);
}
