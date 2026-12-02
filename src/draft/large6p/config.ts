import {
  getTileCount,
  getRingForIndex,
  getRingStartIndex,
} from "~/utils/hexCoordinates";
import { rotateSlice } from "~/utils/hexagonal";
import { mapStringOrder } from "~/data/mapStringOrder";
import { LARGE_6P_EQ_SLICE, LARGE_6P_SLICE } from "../sliceShapes";
import { DraftConfig } from "../types";
import { createLargeDraftGenerator } from "./generate";

export const LARGE_6P_TYPES = [
  "milty6plarge",
  "miltyeq6plarge",
  "heisen6plarge",
] as const;
export type Large6pType = (typeof LARGE_6P_TYPES)[number];

export const LARGE_5P_TYPES = [
  "milty5plarge",
  "miltyeq5plarge",
  "heisen5plarge",
] as const;
export type LargeDraftType = Large6pType | (typeof LARGE_5P_TYPES)[number];
const largeDraftTypes = [...LARGE_5P_TYPES, ...LARGE_6P_TYPES];

export function isLargeDraft(type: string): type is LargeDraftType {
  return largeDraftTypes.some((format) => format === type);
}

const mapSize = 4;
const fullLayout = [0, 1, 2, 3, 4, 5];
const fivePlayerLayout = [1, 2, 3, 4, 5];

// Replaces the northern Milty slice and its home. The seven links across the
// hyperlanes reproduce the ordinary boundary between two Milty Large slices.
// Each physical tile number occurs once across the PoK and TE sets.
// The TE tiles have their printed orientation for map strings with numeric IDs.
const fivePlayerHyperlanes = {
  1: { systemId: "123" },
  7: { systemId: "124" },
  8: { systemId: "83A", rotation: 240 },
  19: { systemId: "86B", rotation: 240 },
  20: { systemId: "87B", rotation: 120 },
  36: { systemId: "84A", rotation: 300 },
  37: { systemId: "85A", rotation: 180 },
  38: { systemId: "91B", rotation: 120 },
  59: { systemId: "89B", rotation: 240 },
  60: { systemId: "90B", rotation: 240 },
} satisfies DraftConfig["presetTiles"];

function getCoreSlicePositions(rotations: number[]) {
  const northernCore: [number, number][] = [
    [0, -1],
    [-1, -1],
    [1, -2],
    [0, -2],
  ];
  return rotations.map((rotation) =>
    rotateSlice(northernCore, rotation).map(([x, y]) => {
      const idx = mapStringOrder.findIndex((tile) => tile.x === x && tile.y === y);
      // At the seam, tile 8 is a hyperlane and 18 is the shared border.
      return rotations.length === 5 && idx === 8 ? 18 : idx;
    }),
  );
}

function createConfig(
  type: LargeDraftType,
  offsets: [number, number][],
  mecatolPathSystemIndices: number[],
  rotations = fullLayout,
): DraftConfig {
  const isNucleus = type.startsWith("heisen");
  const isEq = type.startsWith("miltyeq");
  const numPlayers = rotations.length;
  const presetTiles = numPlayers === 5 ? fivePlayerHyperlanes : {};
  const homeIdxInMapString = rotations.map(
    (rotation) => getRingStartIndex(mapSize) + mapSize * rotation,
  );
  const seatTilePlacement = Object.fromEntries(
    rotations.map((rotation, seat) => [seat, rotateSlice(offsets, rotation)]),
  );
  const seatIndices = homeIdxInMapString.map((homeIdx, seat) => {
    const home = mapStringOrder[homeIdx];
    return seatTilePlacement[seat].map(([x, y]) =>
      mapStringOrder.findIndex(
        (tile) => tile.x === home.x + x && tile.y === home.y + y,
      ),
    );
  });
  const owned = new Set([
    0,
    ...homeIdxInMapString,
    ...seatIndices.flat(),
    ...Object.keys(presetTiles).map(Number),
  ]);
  const modifiableMapTiles = Array.from(
    { length: getTileCount(mapSize) },
    (_, idx) => idx,
  ).filter((idx) => !owned.has(idx));

  const layout = {
    type,
    mapSize,
    numPlayers,
    homeIdxInMapString,
    numSystemsInSlice: offsets.length,
    seatTilePlacement,
    modifiableMapTiles,
    mecatolPathSystemIndices,
    coreSlicePositions:
      isNucleus ? getCoreSlicePositions(rotations) : undefined,
    minorFactionsEqPositions:
      isEq
        ? modifiableMapTiles.filter((idx) => getRingForIndex(idx) === 2)
        : undefined,
    presetTiles,
    closedMapTiles: [],
    seatTilePositions: [
      { x: 0, y: 0 },
      ...offsets.map(([x, y]) => ({ x: -x, y: -y })),
    ],
    sliceHeight: isNucleus ? 3 : 4,
    sliceConcentricCircles: 2,
    wOffsetMultiplier: isEq ? 0 : -0.75,
  } satisfies Omit<DraftConfig, "generateSlices" | "generateMap">;
  return { ...layout, ...createLargeDraftGenerator(layout, seatIndices) };
}

export const milty6plarge = createConfig(
  "milty6plarge",
  LARGE_6P_SLICE,
  [1, 6, 7],
);
export const miltyeq6plarge = createConfig(
  "miltyeq6plarge",
  LARGE_6P_EQ_SLICE,
  [1, 5, 6],
);
export const heisen6plarge = createConfig(
  "heisen6plarge",
  LARGE_6P_SLICE.slice(0, 6),
  [1],
);
export const milty5plarge = createConfig(
  "milty5plarge",
  LARGE_6P_SLICE,
  [1, 6, 7],
  fivePlayerLayout,
);
export const miltyeq5plarge = createConfig(
  "miltyeq5plarge",
  LARGE_6P_EQ_SLICE,
  [1, 5, 6],
  fivePlayerLayout,
);
export const heisen5plarge = createConfig(
  "heisen5plarge",
  LARGE_6P_SLICE.slice(0, 6),
  [1],
  fivePlayerLayout,
);
