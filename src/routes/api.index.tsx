import { createFileRoute } from "@tanstack/react-router";
import {
	ApiReferenceList,
	validateApiReferenceListSearch,
} from "../components/api-reference/list";

export const Route = createFileRoute("/api/")({
	validateSearch: validateApiReferenceListSearch,
	component: ApiReferenceList,
});
