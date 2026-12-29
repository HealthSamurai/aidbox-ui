import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { routeTree } from "./routeTree.gen";
import "./index.css";
import { AidboxClientProvider } from "./AidboxClient";
import { UI_BASE_PATH } from "./shared/const";
import { VimModeProvider } from "./shared/vim-mode";
import { getAidboxBaseURL } from "./utils";
import { legacyConsolePath } from "./utils/legacy-console-url";

const legacyPath = legacyConsolePath(window.location);
if (legacyPath !== undefined) {
	window.history.replaceState(null, "", `${UI_BASE_PATH}${legacyPath}`);
}

// After an Aidbox upgrade, an open tab still requests chunks by their old names.
// TanStack Router reloads the page when a route chunk fails to load, but not when
// a React.lazy one does; Vite reports both here. Reload once per error message so
// a chunk that stays broken can't cause a reload loop.
window.addEventListener("vite:preloadError", (event) => {
	const key = `aidbox_ui_reload:${event.payload.message}`;
	if (sessionStorage.getItem(key)) return;
	sessionStorage.setItem(key, "1");
	window.location.reload();
});

const router = createRouter({ basepath: UI_BASE_PATH, routeTree });

const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			refetchOnReconnect: false,
		},
	},
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}

	interface StaticDataRouteOption {
		title?: string;
	}
}

const baseurl = getAidboxBaseURL();
const root = document.getElementById("root");
if (root) {
	createRoot(root).render(
		<StrictMode>
			<QueryClientProvider client={queryClient}>
				<AidboxClientProvider baseurl={baseurl}>
					<VimModeProvider>
						<RouterProvider router={router} />
					</VimModeProvider>
				</AidboxClientProvider>
			</QueryClientProvider>
		</StrictMode>,
	);
}
