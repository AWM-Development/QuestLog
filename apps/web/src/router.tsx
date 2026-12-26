import { Navigate, Outlet, createBrowserRouter } from "react-router";
import { RouteErrorBoundary } from "./components/utilities/ErrorBoundary.js";
import { PlaceholderPage } from "./components/utilities/PlaceholderPage.js";
import { ChatPage } from "./features/agent-chat/index.js";
import { RequireSignIn, SignInPage } from "./features/auth/index.js";
import { CampaignListPage } from "./features/campaigns/index.js";
import {
	SessionEditorPage,
	SessionListPage,
} from "./features/session-log/index.js";
import { SourcesPage } from "./features/sources/index.js";
import { AppShell } from "./layouts/AppShell.js";

export const router = createBrowserRouter([
	{
		path: "/sign-in",
		element: <SignInPage />,
		errorElement: <RouteErrorBoundary />,
	},
	{
		path: "/",
		element: (
			<RequireSignIn>
				<AppShell />
			</RequireSignIn>
		),
		errorElement: <RouteErrorBoundary />,
		children: [
			{ index: true, element: <Navigate to="/campaigns" replace /> },
			{ path: "campaigns", element: <CampaignListPage /> },
			{
				path: "campaign/:id",
				element: <Outlet />,
				errorElement: <RouteErrorBoundary />,
				children: [
					{
						index: true,
						element: <PlaceholderPage title="Campaign Home" />,
					},
					{
						path: "chat",
						element: <ChatPage />,
					},
					{
						path: "chat/:conversationId",
						element: <ChatPage />,
					},
					{
						path: "sessions",
						element: <SessionListPage />,
					},
					{
						path: "sessions/:sessionId",
						element: <SessionEditorPage />,
					},
					{
						path: "entities",
						element: <PlaceholderPage title="Entities" />,
					},
					{
						path: "prep",
						element: <PlaceholderPage title="Session Prep" />,
					},
					{
						path: "sources",
						element: <SourcesPage />,
					},
					{
						path: "settings",
						element: <PlaceholderPage title="Settings" />,
					},
				],
			},
		],
	},
]);
