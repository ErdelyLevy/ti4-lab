import {
  createCsrfMiddleware,
  createMiddleware,
  createServerOnlyFn,
  createStart,
} from "@tanstack/react-start";
import { getBaseUrl } from "./env.server";

// The old fly.dev hostname is permanently moved to the real domain.
const canonicalHost = createMiddleware().server(({ request, next }) => {
  const url = new URL(request.url);
  const baseUrl = getBaseUrl();
  if (url.hostname === "ti4-lab.fly.dev" && url.origin !== baseUrl) {
    const location = new URL(baseUrl);
    location.pathname = url.pathname;
    location.search = url.search;
    return new Response(null, {
      status: 301,
      headers: { Location: location.toString() },
    });
  }
  return next();
});

const matchesOrigin = createServerOnlyFn(
  (origin: string, request: Request) =>
    origin === (process.env.BASE_URL ? getBaseUrl() : new URL(request.url).origin),
);

const csrf = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
  origin: (origin, { request }) => matchesOrigin(origin, request),
});

export const startInstance = createStart(() => ({
  requestMiddleware: [canonicalHost, csrf],
}));
