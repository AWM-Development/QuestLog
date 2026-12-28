import { PageContainer, PageHeader } from "@questlog/ui/layout/PageScaffold.js";

interface PlaceholderPageProps {
	title: string;
}

export function PlaceholderPage({ title }: PlaceholderPageProps) {
	return (
		<PageContainer style={{ padding: "var(--space-8)" }}>
			<PageHeader title={title} />
			<p style={{ color: "var(--text-secondary)" }}>Coming soon</p>
		</PageContainer>
	);
}
