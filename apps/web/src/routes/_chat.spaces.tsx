import { createFileRoute } from "@tanstack/react-router";

import { SpacesPage } from "../components/spaces/SpacesPage";

export const Route = createFileRoute("/_chat/spaces")({
  component: SpacesPage,
});
