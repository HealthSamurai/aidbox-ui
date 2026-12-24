import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import sbom from "rollup-plugin-sbom";
import { defineConfig, type PluginOption } from "vite";
import claudeChat from "./vite-plugin-claude-chat.ts";

const ReactCompilerConfig = {};

// The kit's package.json has no "sideEffects" field, so Rollup keeps every module
// its index re-exports in the chunk that imports the index. That put CodeMirror,
// react-hook-form and other kit dependencies into the entry chunk even when only
// lazy pages use them. The kit's JS modules have no top-level side effects.
const KIT_JS_MODULE =
	/\/node_modules\/@health-samurai\/react-components\/dist\/.+\.js$/;

export default defineConfig({
	base: "./",
	optimizeDeps: {
		exclude: ["@health-samurai/aidbox-fhirpath-lsp"],
	},
	// server: {
	// 	fs: {
	// 		allow: [".."],
	// 	},
	// },
	plugins: [
		{
			name: "inject-base-href",
			transformIndexHtml: {
				order: "pre",
				handler(html, ctx) {
					if (ctx.server) {
						return html.replace("<head>", `<head>\n\t<base href="/">`);
					}
					// The backend rewrites this exact <base> tag with the BOX_WEB_BASE_URL path.
					// The script then derives the prefix from the browser URL instead, since a
					// gateway may add one Aidbox doesn't know about. Keep in sync with getPathPrefix.
					return html.replace(
						"<head>",
						`<head>
	<base href="/static/aidbox-ui/">
	<script>(function(){var p=location.pathname+"/",i=p.indexOf("/u/");if(i!==-1)document.querySelector("base").href=p.slice(0,i)+"/static/aidbox-ui/"})()</script>`,
					);
				},
			},
		},
		claudeChat(),
		tailwindcss(),
		tanstackRouter({
			target: "react",
			autoCodeSplitting: true,
		}),
		react({
			babel: {
				plugins: [["babel-plugin-react-compiler", ReactCompilerConfig]],
			},
		}),
		// SBOM=1 (the SBOM workflow): a CycloneDX SBOM of the packages whose code
		// ends up in the bundle -- what ships, without build tools. Off by default,
		// so the published dist doesn't carry it.
		process.env.SBOM === "1" &&
			// Typed for Rollup, whose Plugin differs from Vite's only in optional hook fields.
			(sbom({
				outDir: "sbom",
				outFilename: "sbom.cdx",
				includeWellKnown: false,
			}) as PluginOption),
	],
	resolve: {
		alias: {
			"@aidbox-ui": "/src",
		},
	},
	build: {
		rollupOptions: {
			treeshake: {
				moduleSideEffects: (id) => !KIT_JS_MODULE.test(id),
			},
			output: {
				// Otherwise every icon shared by a different set of pages becomes its
				// own sub-kilobyte chunk, and a page loads dozens of them. Rollup puts
				// React, the icons' only dependency, into this chunk too.
				manualChunks: (id) =>
					id.includes("/node_modules/lucide-react/") ? "icons" : undefined,
			},
		},
	},
});
