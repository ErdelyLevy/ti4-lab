import { getTileCount, getRingStartIndex } from "~/utils/hexCoordinates";
import { rotateSlice } from "~/utils/hexagonal";
import { mapStringOrder } from "~/data/mapStringOrder";
import { LARGE_6P_SLICE } from "../sliceShapes";
import { DraftConfig } from "../types";
import { createLarge6pGenerator } from "./generate";

export const LARGE_6P_TYPES = [
  "milty6plarge",
  "miltyeq6plarge",
  "heisen6plarge",
] as const;
export type Large6pType = (typeof LARGE_6P_TYPES)[number];

export function isLarge6p(type: string): type is Large6pType {
  return LARGE_6P_TYPES.some((format) => format === type);
}

const mapSize = 4;
const numPlayers = 6;
const homeIdxInMapString = Array.from(
  { length: numPlayers },
  (_, seat) => getRingStartIndex(mapSize) + mapSize * seat,
);

function getCoreSlicePositions() {
  const northernCore: [number, number][] = [
    [0, -1],
    [-1, -1],
    [1, -2],
    [0, -2],
  ];
  return homeIdxInMapString.map((_, seat) =>
    rotateSlice(northernCore, seat).map(([x, y]) =>
      mapStringOrder.findIndex((tile) => tile.x === x && tile.y === y),
    ),
  );
}

function createConfig(
  type: Large6pType,
  numSystemsInSlice: number,
): DraftConfig {
  const offsets = LARGE_6P_SLICE.slice(0, numSystemsInSlice);
  const seatTilePlacement = Object.fromEntries(
    homeIdxInMapString.map((_, seat) => [seat, rotateSlice(offsets, seat)]),
  );
  const seatIndices = homeIdxInMapString.map((homeIdx, seat) => {
    const home = mapStringOrder[homeIdx];
    return seatTilePlacement[seat].map(([x, y]) =>
      mapStringOrder.findIndex(
        (tile) => tile.x === home.x + x && tile.y === home.y + y,
      ),
    );
  });
  const owned = new Set([0, ...homeIdxInMapString, ...seatIndices.flat()]);
  const modifiableMapTiles = Array.from(
    { length: getTileCount(mapSize) },
    (_, idx) => idx,
  ).filter((idx) => !owned.has(idx));

  const layout = {
    type,
    mapSize,
    numPlayers,
    homeIdxInMapString,
    numSystemsInSlice,
    seatTilePlacement,
    modifiableMapTiles,
    mecatolPathSystemIndices: type === "heisen6plarge" ? [1] : [1, 6, 7],
    coreSlicePositions:
      type === "heisen6plarge" ? getCoreSlicePositions() : undefined,
    minorFactionsEqPositions:
      type === "miltyeq6plarge" ? modifiableMapTiles : undefined,
    presetTiles: {},
    closedMapTiles: [],
    seatTilePositions: [
      { x: 0, y: 0 },
      ...offsets.map(([x, y]) => ({ x: -x, y: -y })),
    ],
    sliceHeight: type === "heisen6plarge" ? 3 : 4,
    sliceConcentricCircles: 2,
    wOffsetMultiplier: -0.75,
  } satisfies Omit<DraftConfig, "generateSlices" | "generateMap">;
  return { ...layout, ...createLarge6pGenerator(layout, seatIndices) };
}

export const milty6plarge = createConfig("milty6plarge", 9);
export const miltyeq6plarge = createConfig("miltyeq6plarge", 8);
export const heisen6plarge = createConfig("heisen6plarge", 6);
