import { DISCORD_OAUTH_URLS } from "./discord/oauthUrls";

declare global {
  var env: Env;
}

type Env = {
  baseUrl: string;
  discordOauthUrl: string;
};

const localEnv = {
  baseUrl: "http://localhost:3000",
  discordOauthUrl: DISCORD_OAUTH_URLS.local,
};

const prodEnv = {
  baseUrl: "https://tidraft.com",
  discordOauthUrl: DISCORD_OAUTH_URLS.production,
};

export function initEnv() {
  const defaults = process.env.NODE_ENV === "production" ? prodEnv : localEnv;
  global.env = { ...defaults, baseUrl: getBaseUrl() };
}

export function getBaseUrl() {
  const configured = process.env.BASE_URL;
  if (!configured) {
    return process.env.NODE_ENV === "production"
      ? prodEnv.baseUrl
      : localEnv.baseUrl;
  }
  const url = new URL(configured);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !/^\/(?:[a-zA-Z0-9._~-]+\/)*[a-zA-Z0-9._~-]*$/.test(url.pathname) ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "BASE_URL must be an HTTP(S) URL with an optional path, such as https://example.org/ti4",
    );
  }
  return url.origin + url.pathname.replace(/\/$/, "");
}

export function getBasePath() {
  return new URL(getBaseUrl()).pathname.replace(/\/$/, "");
}
