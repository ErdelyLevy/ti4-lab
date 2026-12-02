import { createFileRoute } from "@tanstack/react-router";
import { spotifyApi } from "~/vendors/spotifyApi";
import { appPath } from "~/utils/appPath";

// Spotify's OAuth redirect lands here.
export const Route = createFileRoute("/voices/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const voices = appPath("/voices");

        if (!code) {
          return new Response(null, {
            status: 302,
            headers: { Location: voices },
          });
        }

        const redirectUrl = new URL(process.env.SPOTIFY_OAUTH_REDIRECT_URI!);
        const { accessToken, refreshToken, expiresIn } =
          await spotifyApi.exchangeCodeForToken(
            code,
            redirectUrl.toString(),
            process.env.SPOTIFY_OAUTH_CLIENT_ID!,
            process.env.SPOTIFY_OAUTH_CLIENT_SECRET!,
          );

        const headers = new Headers({ Location: voices });
        headers.append(
          "Set-Cookie",
          `spotifyAccessToken=${accessToken}; Path=${appPath("/")}; Max-Age=${expiresIn}; SameSite=Lax`,
        );
        headers.append(
          "Set-Cookie",
          `spotifyRefreshToken=${refreshToken}; Path=${appPath("/")}; SameSite=Lax`,
        );
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
