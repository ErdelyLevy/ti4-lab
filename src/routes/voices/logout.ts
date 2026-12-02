import { createFileRoute } from "@tanstack/react-router";
import { appPath } from "~/utils/appPath";

export const Route = createFileRoute("/voices/logout")({
  server: {
    handlers: {
      GET: () => {
        const headers = new Headers({
          Location: appPath("/voices"),
        });
        headers.append(
          "Set-Cookie",
          `spotifyAccessToken=; Path=${appPath("/")}; Max-Age=0; SameSite=Lax`,
        );
        headers.append(
          "Set-Cookie",
          `spotifyRefreshToken=; Path=${appPath("/")}; Max-Age=0; SameSite=Lax`,
        );
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
