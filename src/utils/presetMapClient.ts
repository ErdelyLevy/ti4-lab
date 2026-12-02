/** Links and requests for preset maps shared by the listing, detail page and generator. */

import { likePreset } from "~/server/presetMaps.functions";
import { appPath } from "~/utils/appPath";

export function presetImageUrl(
  preset: { id: string; imageUrl: string | null },
  origin = "",
): string {
  const path = `/map-preset/${preset.id}.png`;
  return preset.imageUrl ?? (origin ? origin + path : appPath(path));
}

export function mapGeneratorHref(mapString: string, origin = ""): string {
  const path = `/map-generator?map=${encodeURIComponent(mapString)}`;
  return origin ? origin + path : appPath(path);
}

/** Likes a map (once per visitor); returns the new like total, or null on failure. */
export async function postPresetMapLike(id: string): Promise<number | null> {
  return likePreset({ data: id }).catch(() => null);
}
