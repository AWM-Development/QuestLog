import { inputField, inputFieldFocus } from "@questlog/ui/styles.js";
import {
	type CSSProperties,
	type InputHTMLAttributes,
	forwardRef,
	useState,
} from "react";

interface InputProps
	extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
	/** Override background (e.g. "var(--bg-void)" for inputs inside elevated modals) */
	background?: string;
	/** "md" (default) matches forms; "sm" matches compact search inputs. */
	size?: "sm" | "md";
}

const smallStyle: CSSProperties = {
	padding: "var(--space-1-5) var(--space-2-5)",
	fontSize: "11px",
	borderRadius: "var(--r-sm)",
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
	{ background, size = "md", style, ...rest },
	ref,
) {
	const [focused, setFocused] = useState(false);

	const computedStyle: CSSProperties = {
		...inputField,
		...(size === "sm" ? smallStyle : {}),
		...(background ? { backgroundColor: background } : {}),
		...(focused ? inputFieldFocus : {}),
		...style,
	};

	return (
		<input
			ref={ref}
			style={computedStyle}
			onFocus={(e) => {
				setFocused(true);
				rest.onFocus?.(e);
			}}
			onBlur={(e) => {
				setFocused(false);
				rest.onBlur?.(e);
			}}
			{...rest}
		/>
	);
});
