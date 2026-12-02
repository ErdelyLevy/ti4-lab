import { afterEach, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { systemData } from "~/data/systemData";
import { hexSides, hexVertices } from "~/components/Hex/hexUtils";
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
import { getHexPosition } from "~/utils/positioning";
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

test("every drawn hyperlane segment joins a route between playable hexes", () => {
  const map = generateEmptyMap(draftConfig.milty5plarge);
  const sides = hexSides(hexVertices(1));
  const centers = map.map(({ position }) =>
    getHexPosition(position.x, position.y, 1, 0),
  );
  const neighbors = centers.map((center) =>
    sides.map(({ x, y }) =>
      centers.findIndex(
        (other) =>
          Math.hypot(center.x + 2 * x - other.x, center.y + 2 * y - other.y) <
          1e-6,
      ),
    ),
  );
  const lanes = map.map((tile) => {
    if (tile.type !== "SYSTEM") return undefined;
    const turns = (tile.rotation ?? 0) / 60;
    return systemData[tile.systemId].hyperlanes?.map(([a, b]) => [
      (a + turns) % 6,
      (b + turns) % 6,
    ]);
  });
  const completeSegments = new Set<string>();

  function trace(start: number, idx: number, entry: number, path: string[]) {
    const pairs = lanes[idx];
    if (!pairs) {
      if (idx !== -1 && idx !== start && map[idx].type !== "CLOSED") {
        path.forEach((segment) => completeSegments.add(segment));
      }
      return;
    }

    for (const [segment, [a, b]] of pairs.entries()) {
      if (entry !== a && entry !== b) continue;
      const key = `${idx}:${segment}`;
      if (path.includes(key)) continue;
      const exit = entry === a ? b : a;
      trace(start, neighbors[idx][exit], (exit + 3) % 6, [...path, key]);
    }
  }

  for (const [idx, adjacent] of neighbors.entries()) {
    if (lanes[idx] || map[idx].type === "CLOSED") continue;
    adjacent.forEach((next, side) => trace(idx, next, (side + 3) % 6, []));
  }
  for (const [idx, pairs] of lanes.entries()) {
    pairs?.forEach((_, segment) =>
      expect(completeSegments.has(`${idx}:${segment}`)).toBe(true),
    );
  }
});

test("upgrades the legacy seam in saved drafts and presets without changing picks", () => {
  const config = draftConfig.miltyeq5plarge;
  const presetMap = generateEmptyMap(config);
  const legacy = [
    [1, "123", 0],
    [7, "124", 0],
    [8, "83A", 240],
    [19, "86B", 240],
    [20, "87B", 120],
    [36, "84A", 300],
    [37, "85A", 180],
    [38, "91B", 120],
    [59, "89B", 240],
    [60, "90B", 240],
  ] as const;
  for (const [idx, systemId, rotation] of legacy) {
    presetMap[idx] = { ...presetMap[idx], type: "SYSTEM", systemId, rotation };
  }
  const original = {
    settings: { type: config.type },
    presetMap,
    selections: [{ type: "PLACE_TILE", systemId: "19", mapIdx: 2 }],
  };
  const custom = structuredClone(original);
  Object.assign(custom.presetMap[1], { rotation: 60 });
  const sql = readFileSync(
    new URL(
      "../../drizzle/migrations/0016_fix_large5p_hyperlanes.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const db = new Database(":memory:");
  try {
    db.exec(`
      CREATE TABLE drafts (id TEXT, data BLOB, imageUrl TEXT, incompleteImageUrl TEXT);
      CREATE TABLE draftPresets (data TEXT);
    `);
    const insert = db.prepare(
      "INSERT INTO drafts VALUES (?, ?, 'cached-complete', 'cached-incomplete')",
    );
    insert.run("old", Buffer.from(JSON.stringify(original)));
    insert.run("custom", JSON.stringify(custom));
    db.prepare("INSERT INTO draftPresets VALUES (?)").run(
      JSON.stringify(original),
    );
    db.exec(sql);
    const rows = db.prepare("SELECT * FROM drafts ORDER BY id").all() as {
      data: string;
      imageUrl: string | null;
      incompleteImageUrl: string | null;
    }[];
    expect(JSON.parse(rows[0].data)).toEqual(custom);
    expect(rows[0].imageUrl).toBe("cached-complete");
    const updated = JSON.parse(rows[1].data);
    const expected = generateEmptyMap(config);
    for (const idx of Object.keys(config.presetTiles).map(Number)) {
      const tile = expected[idx];
      expect(tile.type).toBe("SYSTEM");
      if (tile.type === "SYSTEM") tile.rotation ??= 0;
    }
    expect(updated).toEqual({ ...original, presetMap: expected });
    expect(rows[1]).toMatchObject({ imageUrl: null, incompleteImageUrl: null });
    const preset = db.prepare("SELECT data FROM draftPresets").pluck().get();
    expect(JSON.parse(preset as string)).toEqual(updated);
    db.exec(sql);
    expect(
      db.prepare("SELECT data FROM drafts WHERE id = 'old'").pluck().get(),
    ).toBe(rows[1].data);
  } finally {
    db.close();
  }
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
