import { getRouteApi } from "@tanstack/react-router";

export function useBaseUrl() {
  return getRouteApi("__root__").useRouteContext({
    select: (context) => context.baseUrl,
  });
}
