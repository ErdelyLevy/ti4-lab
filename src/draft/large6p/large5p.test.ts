import { afterEach, expect, test, vi } from "vitest";
import { systemData } from "~/data/systemData";
import { matchesLarge5pMap, mapConfigs } from "~/mapgen/mapConfigs";
import {
  decodeAsyncMapString,
  decodeTtpgMapString,
  encodeAsyncMapString,
  encodeTtpgMapString,
} from "~/mapgen/utils/externalMapStringCodec";
import {
  decodeMapString,
  encodeMapString,
} from "~/mapgen/utils/mapStringCodec";
import {
  buildPresetMap,
  extractSlicesFromMap,
  mapConfigToCompatibleDraftTypes,
} from "~/mapgen/utils/mapToDraft";
import {
  buildHexGraph,
  getGraphDistance,
  getGraphNeighbors,
} from "~/utils/hexDistance";
import { generateEmptyMap, hydrateMap } from "~/utils/map";
import { getSystemPool } from "~/utils/system";
import { withDraftOrder } from "~/utils/draftOrder.server";
import type { DraftSettings } from "~/types";
import { getMaxAvailableSlices } from "~/routes/draft/prechoice/-utils";
import { buildInitialDraft } from "../buildInitialDraft";
import { draftConfig } from "../draftConfig";
import { LARGE_5P_TYPES } from "./config";

const players = Array.from({ length: 5 }, (_, id) => ({
  id,
  name: String(id),
}));

function sliceIndices(config: (typeof draftConfig)["milty5plarge"]) {
  const map = generateEmptyMap(config);
  return config.homeIdxInMapString.map((idx, seat) => {
    const home = map[idx].position;
    return config.seatTilePlacement[seat].map(([x, y]) =>
      map.findIndex(
        ({ position }) =>
          position.x === home.x + x && position.y === home.y + y,
      ),
    );
  });
}

afterEach(() => vi.restoreAllMocks());

test("ten unique hyperlanes reproduce a regular slice boundary with no extra edges", () => {
  const six = draftConfig.milty6plarge;
  const five = draftConfig.milty5plarge;
  const map = generateEmptyMap(five);
  const sixGraph = buildHexGraph(generateEmptyMap(six), {
    includeOpenTiles: true,
  });
  const fiveGraph = buildHexGraph(map, { includeOpenTiles: true });
  const fullSlices = sliceIndices(six);
  const seam = new Set([six.homeIdxInMapString[0], ...fullSlices[0]]);
  const tiles = Object.entries(five.presetTiles);
  expect(new Set(tiles.map(([idx]) => Number(idx)))).toEqual(seam);
  expect(tiles).toHaveLength(10);
  expect(
    tiles.every(
      ([, { systemId }]) => systemData[systemId].type === "HYPERLANE",
    ),
  ).toBe(true);
  expect(
    new Set(tiles.map(([, { systemId }]) => parseInt(systemId, 10))).size,
  ).toBe(10);

  const left = fullSlices[5];
  const right = fullSlices[1];
  const expected = new globalThis.Map<number, Set<number>>();
  function bridge(a: number, b: number) {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      if (!expected.has(from)) expected.set(from, new Set());
      expected.get(from)!.add(to);
    }
  }
  for (const [slot, idx] of fullSlices[0].entries()) {
    for (const neighbor of getGraphNeighbors(sixGraph, idx)) {
      const rightSlot = right.indexOf(neighbor);
      if (rightSlot !== -1) bridge(left[slot], right[rightSlot]);
    }
  }
  expect([...expected.values()].flatMap((set) => [...set])).toHaveLength(14);

  for (const { idx } of map) {
    if (seam.has(idx)) {
      expect(getGraphNeighbors(fiveGraph, idx)).toHaveLength(0);
      continue;
    }
    const physical = getGraphNeighbors(sixGraph, idx).filter(
      (neighbor) => !seam.has(neighbor),
    );
    expect(new Set(getGraphNeighbors(fiveGraph, idx))).toEqual(
      new Set([...physical, ...(expected.get(idx) ?? [])]),
    );
  }
  for (const [i, home] of five.homeIdxInMapString.entries()) {
    const next = five.homeIdxInMapString[(i + 1) % players.length];
    expect(getGraphDistance(fiveGraph, home, next)).toBe(4);
    expect(getGraphDistance(fiveGraph, home, 0)).toBe(4);
  }
});

test("EQ Large has two equidistant systems per five-player border", () => {
  const config = draftConfig.miltyeq5plarge;
  const map = generateEmptyMap(config);
  const graph = buildHexGraph(map, { includeOpenTiles: true });
  const borderDistances = config.homeIdxInMapString.map(() => [] as number[]);
  for (const idx of config.modifiableMapTiles) {
    const distances = config.homeIdxInMapString.map((home) =>
      getGraphDistance(graph, idx, home),
    );
    const distance = Math.min(...distances);
    const border = distances.findIndex(
      (value, i) =>
        value === distance && distances[(i + 1) % players.length] === distance,
    );
    expect(distances.filter((value) => value === distance)).toHaveLength(2);
    expect(border).toBeGreaterThanOrEqual(0);
    borderDistances[border].push(distance);
  }
  expect(borderDistances.map((distances) => distances.sort())).toEqual(
    Array.from({ length: 5 }, () => [2, 3]),
  );
});

test.each([
  [LARGE_5P_TYPES[0], 9, 0],
  [LARGE_5P_TYPES[1], 7, 10],
  [LARGE_5P_TYPES[2], 6, 15],
] as const)(
  "%s generates, drafts and round-trips a four-ring map",
  (type, size, shared) => {
    const config = draftConfig[type];
    const indices = sliceIndices(config);
    expect(indices.every((slice) => slice.length === size)).toBe(true);
    expect(config.modifiableMapTiles).toHaveLength(shared);
    const positions = [
      0,
      ...config.homeIdxInMapString,
      ...config.modifiableMapTiles,
      ...indices.flat(),
      ...Object.keys(config.presetTiles).map(Number),
    ];
    expect([...positions].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 61 }, (_, i) => i),
    );
    expect(
      config.coreSlicePositions?.every((core) =>
        core.every((idx) => config.modifiableMapTiles.includes(idx)),
      ) ?? true,
    ).toBe(true);

    let seed = 811;
    vi.spyOn(Math, "random").mockImplementation(() => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    });
    const packs = ["base", "pok"] as const;
    const settings: DraftSettings = {
      type,
      factionGameSets: [...packs],
      tileGameSets: [...packs],
      numFactions: 5,
      numSlices: getMaxAvailableSlices(type, [...packs], false),
      randomizeMap: true,
      randomizeSlices: true,
      draftSpeaker: type === "heisen5plarge",
      allowHomePlanetSearch: false,
      allowEmptyTiles: false,
    };
    expect(settings.numSlices).toBeGreaterThanOrEqual(5);
    const initial = buildInitialDraft(settings, players);
    expect(initial).toBeDefined();
    const draft = withDraftOrder(initial!);
    expect(draft.pickOrder).toHaveLength(type === "heisen5plarge" ? 20 : 15);
    expect(new Set(draft.pickOrder)).toEqual(
      new Set(players.map(({ id }) => id)),
    );
    const map = hydrateMap(
      config,
      draft.presetMap,
      draft.slices,
      players.map(({ id }) => ({
        playerId: id,
        seatIdx: id,
        sliceIdx: 4 - id,
      })),
    );
    expect(matchesLarge5pMap(map)).toBe(true);
    expect(map.some((tile) => tile.type === "OPEN")).toBe(false);
    const ids = map.flatMap((tile) =>
      tile.type === "SYSTEM" ? [tile.systemId] : [],
    );
    expect(new Set(ids).size).toBe(56);
    const graph = buildHexGraph(map);
    const anomalies = new Set(
      map.flatMap((tile) =>
        tile.type === "SYSTEM" && systemData[tile.systemId].anomalies.length
          ? [tile.idx]
          : [],
      ),
    );
    for (const idx of anomalies) {
      expect(
        getGraphNeighbors(graph, idx).some((neighbor) =>
          anomalies.has(neighbor),
        ),
      ).toBe(false);
    }

    const encoded = encodeMapString(map);
    for (const decoded of [
      decodeMapString(encoded),
      decodeTtpgMapString(encodeTtpgMapString(map)),
      decodeAsyncMapString(encodeAsyncMapString(map)),
    ]) {
      expect(decoded?.ringCount).toBe(4);
      expect(encodeMapString(decoded!.map)).toBe(encoded);
      expect(matchesLarge5pMap(decoded!.map)).toBe(true);
    }
    const mapConfig = mapConfigs.milty5plarge;
    expect(mapConfigToCompatibleDraftTypes[mapConfig.id]).toContain(type);
    const { slices, sliceTileIndices } = extractSlicesFromMap(
      map,
      mapConfig,
      config,
    );
    expect(slices.map((slice) => slice.length)).toEqual(Array(5).fill(size));
    expect(
      buildPresetMap(map, sliceTileIndices).filter(
        (tile) => tile.type === "SYSTEM",
      ),
    ).toHaveLength(11 + shared);
    expect(
      config.generateMap?.(settings, getSystemPool(["base"])),
    ).toBeUndefined();
  },
);
