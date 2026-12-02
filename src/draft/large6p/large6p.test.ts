import { afterEach, describe, expect, test, vi } from "vitest";
import { mapStringOrder } from "~/data/mapStringOrder";
import { systemData } from "~/data/systemData";
import {
  generateMapFromConfig,
  mapConfigs,
  matchesLarge6pMap,
} from "~/mapgen/mapConfigs";
import {
  decodeMapString,
  encodeMapString,
} from "~/mapgen/utils/mapStringCodec";
import {
  decodeAsyncMapString,
  decodeTtpgMapString,
  encodeAsyncMapString,
  encodeTtpgMapString,
} from "~/mapgen/utils/externalMapStringCodec";
import {
  buildPresetMap,
  decodeSeededMapData,
  encodeSeededMapData,
  extractSlicesFromMap,
  mapConfigToCompatibleDraftTypes,
} from "~/mapgen/utils/mapToDraft";
import type {
  DraftSettings,
  DraftType,
  GameSet,
  SystemId,
  SystemIds,
} from "~/types";
import { withDraftOrder } from "~/utils/draftOrder.server";
import { axialDistance } from "~/utils/hexCoordinates";
import { generateEmptyMap, hydrateMap } from "~/utils/map";
import { systemIdsToSlice } from "~/utils/slice";
import { getSystemPool } from "~/utils/system";
import { buildInitialDraft } from "../buildInitialDraft";
import {
  hasAdjacentAnomalies,
  coreRerollMap,
  coreRerollSlice,
} from "../common/sliceGenerator";
import { draftConfig } from "../draftConfig";
import { formatForPlayerCount } from "../playerCountFormats";
import {
  buildSliceGenerationConfig,
  getMaxAvailableSlices,
} from "~/routes/draft/prechoice/-utils";
import { calculateSliceValue, draftSliceValueConfig } from "~/stats";
import { DEFAULT_SLICE_SETTINGS } from "../sliceSettings";
import { LARGE_6P_TYPES } from "./config";

const gameSets: GameSet[] = ["base", "pok", "te"];
const pool = getSystemPool(gameSets);
const players = Array.from({ length: 6 }, (_, id) => ({
  id,
  name: `Player ${id + 1}`,
}));

function settings(type: DraftType, numSlices = 6): DraftSettings {
  return {
    type,
    factionGameSets: gameSets,
    tileGameSets: gameSets,
    numFactions: 6,
    numSlices,
    randomizeMap: true,
    randomizeSlices: true,
    draftSpeaker: type.startsWith("heisen"),
    draftPlayerColors: false,
    allowHomePlanetSearch: false,
    allowEmptyTiles: false,
  };
}

function seedRandom(seed: number) {
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
}

afterEach(() => vi.restoreAllMocks());

describe.each([
  ["milty6plarge", 9, 0],
  ["miltyeq6plarge", 7, 12],
  ["heisen6plarge", 6, 18],
] as const)("%s", (type, size, sharedCount) => {
  const config = draftConfig[type];

  test("partitions the four rings into connected, disjoint slices", () => {
    expect(config.mapSize).toBe(4);
    expect(config.homeIdxInMapString).toEqual([37, 41, 45, 49, 53, 57]);
    expect(config.numSystemsInSlice).toBe(size);
    expect(config.modifiableMapTiles).toHaveLength(sharedCount);
    const indices = [0, ...config.modifiableMapTiles];
    config.homeIdxInMapString.forEach((homeIdx, seat) => {
      const home = mapStringOrder[homeIdx];
      const tiles = config.seatTilePlacement[seat].map(([x, y]) =>
        mapStringOrder.findIndex(
          (tile) => tile.x === home.x + x && tile.y === home.y + y,
        ),
      );
      expect(tiles).toHaveLength(size);
      expect(tiles.every((idx) => idx > 0)).toBe(true);
      const connected = [home];
      const pending = tiles.map((idx) => mapStringOrder[idx]);
      while (pending.length) {
        const next = pending.findIndex((tile) =>
          connected.some((existing) => axialDistance(tile, existing) === 1),
        );
        expect(next).toBeGreaterThanOrEqual(0);
        connected.push(...pending.splice(next, 1));
      }
      indices.push(homeIdx, ...tiles);
    });
    expect(indices.sort((a, b) => a - b)).toEqual(
      mapStringOrder.map((_, idx) => idx),
    );
    if (type === "miltyeq6plarge") {
      const north = config.seatTilePlacement[0];
      for (const [x, y] of north) {
        expect(north).toContainEqual([0 - x, x + y]);
      }
      const borders = new Map<string, number[]>();
      for (const idx of config.modifiableMapTiles) {
        const distances = config.homeIdxInMapString.map((home) =>
          axialDistance(mapStringOrder[home], mapStringOrder[idx]),
        );
        const distance = Math.min(...distances);
        const seats = distances.flatMap((d, seat) =>
          d === distance ? [seat] : [],
        );
        expect(seats).toHaveLength(2);
        expect([1, 5]).toContain(seats[1] - seats[0]);
        const border = seats.join(",");
        borders.set(border, [...(borders.get(border) ?? []), distance]);
      }
      expect(borders.size).toBe(6);
      for (const distances of borders.values())
        expect(distances.sort()).toEqual([2, 3]);
    }
    if (type === "heisen6plarge") {
      expect(config.modifiableMapTiles).toEqual(
        Array.from({ length: 18 }, (_, i) => i + 1),
      );
    }
  });

  test.each([6, 7])(
    "generates %i legal, unique slices and supports online seating",
    (count) => {
      seedRandom(605 + size + count);
      const initial = buildInitialDraft(settings(type, count), players);
      expect(initial).toBeDefined();
      const draft = withDraftOrder(initial!);
      expect(draft.pickOrder).toHaveLength(type === "heisen6plarge" ? 24 : 18);
      expect(draft.presetMap).toHaveLength(61);
      expect(draft.slices).toHaveLength(count);
      const slices = draft.slices.map((slice) =>
        slice.tiles.flatMap((tile) =>
          tile.type === "SYSTEM" ? [tile.systemId] : [],
        ),
      );
      expect(slices.every((slice) => slice.length === size)).toBe(true);
      const redCounts = slices.map(
        (slice) => slice.filter((id) => systemData[id].type === "RED").length,
      );
      expect(
        redCounts.every((red) =>
          type === "miltyeq6plarge"
            ? red === 2 || red === 3
            : red === (type === "milty6plarge" ? 3 : 2),
        ),
      ).toBe(true);
      const ids = [
        ...slices.flat(),
        ...draft.presetMap.flatMap((tile) =>
          tile.type === "SYSTEM" ? [tile.systemId] : [],
        ),
      ];
      expect(ids).toHaveLength(size * count + sharedCount + 1);
      expect(new Set(ids).size).toBe(ids.length);
      expect(config.validateLayout?.(draft.presetMap, slices)).toBe(true);

      for (const offset of [0, 1, 3]) {
        const hydrated = hydrateMap(
          config,
          draft.presetMap,
          draft.slices,
          players.map((player, seatIdx) => ({
            playerId: player.id,
            seatIdx,
            sliceIdx: (seatIdx + offset) % count,
          })),
        );
        const placed = Object.fromEntries(
          hydrated.flatMap((tile) =>
            tile.type === "SYSTEM" ? [[tile.idx, tile.systemId]] : [],
          ),
        );
        expect(Object.keys(placed)).toHaveLength(55);
        expect(hasAdjacentAnomalies(placed)).toBe(false);
      }
      const rerolled = coreRerollMap(draft.settings, slices);
      expect(rerolled?.slices).toEqual(slices);
      expect(config.validateLayout?.(rerolled!.map, slices)).toBe(true);

      const newSlice = coreRerollSlice(
        draft.settings,
        draft.presetMap,
        slices,
        0,
      );
      expect(newSlice?.slice).toHaveLength(size);
      expect(
        config.validateLayout?.(draft.presetMap, [
          newSlice!.slice,
          ...slices.slice(1),
        ]),
      ).toBe(true);
    },
  );

  test("round-trips an exported map through the map generator and seeded draft", () => {
    const largeMap = mapConfigs.milty6plarge;
    const map = generateMapFromConfig(largeMap);
    const ids = [...pool];
    const fullMap = map.map((tile) =>
      tile.type === "OPEN"
        ? { ...tile, type: "SYSTEM" as const, systemId: ids.shift()! }
        : tile,
    );
    const decoded = decodeMapString(encodeMapString(fullMap))!;
    expect(decoded.ringCount).toBe(4);
    expect(matchesLarge6pMap(decoded.map)).toBe(true);
    for (const external of [
      decodeTtpgMapString(encodeTtpgMapString(fullMap)),
      decodeAsyncMapString(encodeAsyncMapString(fullMap)),
    ]) {
      expect(external?.ringCount).toBe(4);
      expect(encodeMapString(external!.map)).toBe(encodeMapString(fullMap));
    }
    const { slices, sliceTileIndices } = extractSlicesFromMap(
      decoded.map,
      largeMap,
      config,
    );
    expect(slices.map((slice) => slice.length)).toEqual(Array(6).fill(size));
    const presetMap = buildPresetMap(decoded.map, sliceTileIndices);
    expect(presetMap.filter((tile) => tile.type === "SYSTEM")).toHaveLength(
      sharedCount + 1,
    );
    const seeded = decodeSeededMapData(
      encodeSeededMapData({
        mapConfigId: largeMap.id,
        compatibleDraftTypes: mapConfigToCompatibleDraftTypes[largeMap.id],
        gameSets,
        presetMap,
        slices,
      }),
    )!;
    expect(seeded.compatibleDraftTypes).toContain(type);
    const rebuilt = hydrateMap(
      config,
      seeded.presetMap,
      seeded.slices.map((ids, i) => systemIdsToSlice(config, String(i), ids)),
      players.map(({ id }) => ({ playerId: id, seatIdx: id, sliceIdx: id })),
    );
    expect(encodeMapString(rebuilt)).toBe(encodeMapString(fullMap));
  });

  test("rejects a pool that cannot fill the requested board", () => {
    const baseOnly = getSystemPool(["base"]);
    expect(config.generateMap?.(settings(type), baseOnly)).toBeUndefined();
    expect(getMaxAvailableSlices(type, ["base"], false)).toBeLessThan(6);
  });
});

test("validates anomaly pairs across independently drafted seats", () => {
  const config = draftConfig.milty6plarge;
  const anomalies = pool.filter((id) => systemData[id].anomalies.length);
  const normal = pool.filter((id) => !systemData[id].anomalies.length);
  const slices: SystemIds[] = [normal.slice(0, 9), normal.slice(9, 18)];
  // The inward tile of every slice touches the equivalent tile in the next slice.
  slices[0][7] = anomalies[0] as SystemId;
  slices[1][7] = anomalies[1] as SystemId;
  expect(config.validateLayout?.(generateEmptyMap(config), slices)).toBe(false);
});

test("places six distinct minor factions in the shared Milty EQ Large slots", () => {
  seedRandom(53);
  const config = draftConfig.miltyeq6plarge;
  const initial = buildInitialDraft(
    {
      ...settings("miltyeq6plarge"),
      minorFactionsMode: { mode: "random" },
    },
    players,
  );
  expect(initial).toBeDefined();
  const minorPositions = config.minorFactionsEqPositions!;
  const homes = minorPositions.map((idx) => {
    const tile = initial!.presetMap[idx];
    return tile.type === "SYSTEM"
      ? systemData[tile.systemId].faction
      : undefined;
  });
  expect(homes.every(Boolean)).toBe(true);
  expect(new Set(homes).size).toBe(6);
  const otherShared = config.modifiableMapTiles.filter(
    (idx) => !minorPositions.includes(idx),
  );
  expect(otherShared).toHaveLength(6);
  expect(
    otherShared.every((idx) => initial!.presetMap[idx].type === "SYSTEM"),
  ).toBe(true);
  expect(
    homes.every((faction) => !initial!.availableFactions?.includes(faction!)),
  ).toBe(true);
});

test("keeps the six outer systems fixed when Milty EQ Large drafts minor factions", () => {
  seedRandom(53);
  const type = "miltyeq6plarge";
  const config = draftConfig[type];
  const draft = buildInitialDraft(
    {
      ...settings(type),
      minorFactionsMode: { mode: "sharedPool" },
      minorFactionsInSharedPool: true,
    },
    players,
  );
  expect(draft).toBeDefined();
  for (const idx of config.modifiableMapTiles) {
    const expected = config.minorFactionsEqPositions!.includes(idx)
      ? "OPEN"
      : "SYSTEM";
    expect(draft!.presetMap[idx].type).toBe(expected);
  }
});

const supportedPools: { packs: GameSet[]; limits: number[] }[] = [
  { packs: ["base", "pok"], limits: [6, 6, 6] },
  { packs: gameSets, limits: [7, 8, 8] },
  { packs: [...gameSets, "unchartedstars"], limits: [9, 11, 12] },
];

test.each(supportedPools)(
  "generates at the UI cap for $packs",
  ({ packs, limits }) => {
    for (const [i, type] of LARGE_6P_TYPES.entries()) {
      seedRandom(811 + i);
      const config = draftConfig[type];
      const limit = getMaxAvailableSlices(type, packs, false);
      expect(limit).toBe(limits[i]);
      const defaults = DEFAULT_SLICE_SETTINGS[type];
      const generation = buildSliceGenerationConfig(
        type,
        DEFAULT_SLICE_SETTINGS,
        false,
      );
      const generated = config.generateMap?.(
        {
          ...settings(type, limit),
          tileGameSets: packs,
          sliceGenerationConfig: generation,
        },
        getSystemPool(packs),
      );
      expect(generated?.slices).toHaveLength(limit);
      for (const slice of generated!.slices) {
        const value = calculateSliceValue(
          slice.map((id) => systemData[id]),
          draftSliceValueConfig(config),
        );
        expect(value).toBeGreaterThanOrEqual(defaults.minSliceValue!);
        expect(value).toBeLessThanOrEqual(defaults.maxSliceValue!);
      }
    }
  },
);

test("disabled limits survive JSON and override the Large-format defaults", () => {
  seedRandom(12);
  const type = "milty6plarge";
  const form = {
    ...DEFAULT_SLICE_SETTINGS,
    [type]: {
      ...DEFAULT_SLICE_SETTINGS[type],
      minSliceValue: undefined,
      maxSliceValue: undefined,
      minOptimalResources: undefined,
      minOptimalInfluence: undefined,
      maxLegendaries: undefined,
      minLegendaries: 4,
    },
  };
  const generation = JSON.parse(
    JSON.stringify(buildSliceGenerationConfig(type, form, false)),
  );
  expect(generation).toMatchObject({
    minSliceValue: null,
    maxSliceValue: null,
    minOptimalResources: null,
    minOptimalInfluence: null,
    maxLegendaries: null,
  });
  const draft = buildInitialDraft(
    { ...settings(type), sliceGenerationConfig: generation },
    players,
  );
  const sliceSystems =
    draft?.slices.flatMap((slice) =>
      slice.tiles.flatMap((tile) =>
        tile.type === "SYSTEM" ? [systemData[tile.systemId]] : [],
      ),
    ) ?? [];
  expect(
    sliceSystems.filter((system) =>
      system.planets.some((planet) => planet.legendary),
    ).length,
  ).toBeGreaterThanOrEqual(4);
});

test("Milty Large's minor factions keep the configured slice value range", () => {
  const type = "milty6plarge";
  const generation = buildSliceGenerationConfig(
    type,
    DEFAULT_SLICE_SETTINGS,
    true,
  );
  expect(generation).toMatchObject({ minSliceValue: 18, maxSliceValue: 24 });
});

test("preserves the original six-player formats and seven-player large layout", () => {
  seedRandom(31);
  for (const [type, size, shared] of [
    ["milty", 5, 0],
    ["miltyeq", 4, 6],
    ["heisen", 3, 12],
  ] as const) {
    const config = draftConfig[type];
    expect(generateEmptyMap(config)).toHaveLength(37);
    expect(
      config
        .generateSlices(6, pool, {
          numAlphas: 0,
          numBetas: 0,
          minLegendaries: 0,
        })
        ?.map((ids) => ids.length),
    ).toEqual(Array(6).fill(size));
    expect(config.modifiableMapTiles).toHaveLength(shared);
  }
  expect(generateEmptyMap(draftConfig.miltyeq7plarge)).toHaveLength(61);
  expect(draftConfig.miltyeq7plarge.closedMapTiles).toHaveLength(9);
  expect(formatForPlayerCount("milty", 5)).toBe("milty5p");
  for (const type of LARGE_6P_TYPES)
    expect(formatForPlayerCount(type, 7)).toBeUndefined();
});
