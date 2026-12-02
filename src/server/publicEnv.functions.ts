import { createServerFn } from "@tanstack/react-start";
import { getBaseUrl } from "~/env.server";

export const getPublicBaseUrl = createServerFn({ method: "GET" }).handler(
  getBaseUrl,
);
