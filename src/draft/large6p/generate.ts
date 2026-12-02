import { buildHexGraph, getGraphNeighbors } from "~/utils/hexDistance";
import { factionSystems, systemData } from "~/data/systemData";
import { miltySystemTiers } from "~/data/miltyTileTiers";
import {
  draftSliceValueConfig,
  calculateSliceValue,
  CORE_SLICE_VALUE_CONFIG,
} from "~/stats";
import { generateEmptyMap, optimalStatsForSystems } from "~/utils/map";
import { axialDistance } from "~/utils/hexCoordinates";
import { ANOMALY_RULES, isPlacementLegal } from "~/mapgen/utils/mapLegality";
import type {
  DraftSettings,
  FactionId,
  Map,
  SystemId,
  SystemIds,
} from "~/types";
import { isAlpha, isBeta, isLegendary } from "../helpers/sliceGeneration";
import { shuffle } from "../helpers/randomization";
import { DEFAULT_SLICE_SETTINGS } from "../sliceSettings";
import type { DraftConfig, SliceGenerationConfig } from "../types";
import type { LargeDraftType } from "./config";

type Layout = Omit<DraftConfig, "generateSlices" | "generateMap"> & {
  type: LargeDraftType;
};

const isRed = (id: SystemId) => systemData[id].type === "RED";
const isAnomaly = (id: SystemId) => systemData[id].anomalies.length > 0;
const special = [isAlpha, isBeta, isLegendary];
const maxAttempts = 700;
export const LARGE_NUCLEUS_PATH = [0, 3];
export const largeDraftMinRed = (players: number) => 3 * players;

function resolveLimit(
  value: number | null | undefined,
  defaultValue: number | undefined,
  unbounded: number,
) {
  return (value === undefined ? defaultValue : value) ?? unbounded;
}

type RollOptions = {
  existingMap?: Map;
  otherSlices?: SystemIds[];
  shared?: {
    fixedSlices?: SystemIds[];
    minorFactionPool?: FactionId[];
    keepOpen: boolean;
  };
};

export function largeDraftRedRange(
  type: LargeDraftType,
  hasMinorFactions: boolean,
) {
  const isEq = type.startsWith("miltyeq");
  if ((!isEq && type.startsWith("milty")) || (isEq && hasMinorFactions)) {
    return { min: 3, max: 3 };
  }
  return { min: 2, max: isEq ? 3 : 2 };
}

export function createLargeDraftGenerator(layout: Layout, seats: number[][]) {
  const { type, numSystemsInSlice: size, modifiableMapTiles: shared } = layout;
  const defaults = DEFAULT_SLICE_SETTINGS[type];
  const template = generateEmptyMap(layout);
  const graph = buildHexGraph(template, { includeOpenTiles: true });
  const neighbors = template.map(({ idx }) => getGraphNeighbors(graph, idx));
  const adjacency = new globalThis.Map(neighbors.entries());
  const isNucleus = type.startsWith("heisen");
  const isEq = type.startsWith("miltyeq");
  const hasConflict = (indices: Set<number>) =>
    [...indices].some((idx) => neighbors[idx].some((adj) => indices.has(adj)));

  // Every seat is an option for every slice. Choose anomaly slots that can
  // coexist after rotation, even when players draft a different seat order.
  const anomalyPatterns: number[][] = [];
  for (let mask = 0; mask < 1 << size; mask++) {
    const slots = seats[0].map((_, i) => i).filter((i) => mask & (1 << i));
    if (
      !hasConflict(new Set(seats.flatMap((seat) => slots.map((i) => seat[i]))))
    ) {
      anomalyPatterns.push(slots);
    }
  }

  const sliceAnomalyPositions = (slices: SystemIds[]) => {
    const slots = seats[0]
      .map((_, i) => i)
      .filter((i) => slices.some((slice) => slice[i] && isAnomaly(slice[i])));
    return new Set(seats.flatMap((seat) => slots.map((i) => seat[i])));
  };

  const validateLayout = (map: Map, slices: SystemIds[]) => {
    const sharedAnomalies = map
      .filter((tile) => tile.type === "SYSTEM" && isAnomaly(tile.systemId))
      .map((tile) => tile.idx);
    const options = seats.map((seat) =>
      slices.map((slice) =>
        seat.filter((_, i) => slice[i] && isAnomaly(slice[i])),
      ),
    );
    return (
      !hasConflict(new Set(sharedAnomalies)) &&
      options.every((seat, seatIdx) =>
        seat.every(
          (local, sliceIdx) =>
            !hasConflict(new Set([...sharedAnomalies, ...local])) &&
            options
              .slice(seatIdx + 1)
              .every((otherSeat) =>
                otherSeat.every(
                  (other, otherIdx) =>
                    sliceIdx === otherIdx ||
                    !local.some((idx) =>
                      neighbors[idx].some((adj) => other.includes(adj)),
                    ),
                ),
              ),
        ),
      )
    );
  };

  function dealSlices(
    reds: SystemIds,
    blues: SystemIds,
    redCounts: number[],
    valueOf: (id: SystemId) => number,
  ) {
    const slices: SystemIds[] = redCounts.map(() => []);
    const totals = redCounts.map(() => 0);
    const dealColor = (pool: SystemIds, counts: number[]) => {
      const sorted = pool.sort((a, b) => valueOf(b) - valueOf(a));
      for (let round = 0; round < Math.max(...counts); round++) {
        const recipients = shuffle(slices.map((_, i) => i))
          .filter((i) => counts[i] > round)
          .sort((a, b) => totals[a] - totals[b]);
        const band = sorted.splice(0, recipients.length);
        for (const i of recipients) {
          const compatible = band.findIndex((id) =>
            special.every(
              (test) =>
                !test(systemData[id]) ||
                !slices[i].some((placed) => test(systemData[placed])),
            ),
          );
          if (compatible === -1) return false;
          const [id] = band.splice(compatible, 1);
          slices[i].push(id);
          totals[i] += valueOf(id);
        }
      }
      return true;
    };
    if (
      dealColor(reds, redCounts) &&
      dealColor(
        blues,
        redCounts.map((count) => size - count),
      )
    ) {
      return slices;
    }
  }

  function roll(
    sliceCount: number,
    systemPool: SystemIds,
    config: SliceGenerationConfig = {},
    { existingMap, otherSlices = [], shared: sharedOptions }: RollOptions = {},
  ) {
    if (!Number.isInteger(sliceCount) || sliceCount <= 0) return undefined;
    const fixedSlices = sharedOptions?.fixedSlices;
    const minorFactionPool = sharedOptions?.minorFactionPool;
    const minorFactionSlots =
      minorFactionPool || sharedOptions?.keepOpen
        ? (layout.minorFactionsEqPositions ?? [])
        : [];
    const sharedSystems = shared.filter(
      (idx) => !minorFactionSlots.includes(idx),
    );
    const pool = [...new Set(systemPool)].filter((id) => {
      const kind = systemData[id]?.type;
      return kind === "RED" || kind === "BLUE";
    });
    const sharedCount = sharedOptions ? sharedSystems.length : 0;
    const minValue = resolveLimit(
      config.minSliceValue,
      defaults.minSliceValue,
      -Infinity,
    );
    const maxValue = resolveLimit(
      config.maxSliceValue,
      defaults.maxSliceValue,
      Infinity,
    );
    const minResources = resolveLimit(
      config.minOptimalResources,
      defaults.minOptimalResources,
      0,
    );
    const minInfluence = resolveLimit(
      config.minOptimalInfluence,
      defaults.minOptimalInfluence,
      0,
    );
    const remainingSliceIds = otherSlices.flat();
    const occupiedIds =
      existingMap?.flatMap((tile) =>
        tile.type === "SYSTEM" ? [tile.systemId] : [],
      ) ?? [];
    const usedLegendaries = [...remainingSliceIds, ...occupiedIds].filter(
      (id) => isLegendary(systemData[id]),
    ).length;
    const maxLegendaries =
      resolveLimit(config.maxLegendaries, defaults.maxLegendaries, Infinity) -
      usedLegendaries;
    const minima = [
      config.numAlphas ?? defaults.minAlphaWormholes,
      config.numBetas ?? defaults.minBetaWormholes,
      config.minLegendaries ?? defaults.minLegendaries,
    ].map((count, i) =>
      Math.max(
        0,
        count -
          remainingSliceIds.filter((id) => special[i](systemData[id])).length,
      ),
    );
    const path = layout.mecatolPathSystemIndices ?? [];
    const qualityRules = [
      (slice: SystemIds) => path.every((i) => slice[i] && !isAnomaly(slice[i])),
      (slice: SystemIds) =>
        !!systemData[slice[1]]?.planets.length && !isAnomaly(slice[1]),
      (slice: SystemIds) =>
        slice.slice(0, 3).some((id) => miltySystemTiers[id] === "high"),
    ];
    const requiredQuality = [
      config.safePathToMecatol,
      config.centerTileNotEmpty,
      config.highQualityAdjacent,
    ].map((count, i) =>
      Math.max(0, (count ?? 0) - otherSlices.filter(qualityRules[i]).length),
    );
    const forcedSliceHomes =
      !isEq && !isNucleus &&
      config.hasMinorFactions &&
      config.minorFactionPool
        ? [...new Set(config.minorFactionPool)].filter(
            (id) => factionSystems[id],
          )
        : undefined;
    if (forcedSliceHomes && forcedSliceHomes.length < sliceCount)
      return undefined;
    const { min, max } = largeDraftRedRange(type, !!config.hasMinorFactions);
    if (
      !fixedSlices &&
      (minValue > maxValue ||
        pool.length < size * sliceCount + sharedCount ||
        pool.filter(isRed).length < min * sliceCount ||
        pool.filter((id) => !isRed(id)).length < (size - max) * sliceCount ||
        special.some(
          (test, i) =>
            pool.filter((id) => test(systemData[id])).length < minima[i],
        ) ||
        minima[2] > maxLegendaries ||
        minima.some((count) => count > sliceCount) ||
        requiredQuality.some((count) => count > sliceCount))
    )
      return undefined;
    const valueConfig = draftSliceValueConfig(
      layout,
      config.sliceValueModifiers,
    );
    const valueOf = (id: SystemId) =>
      calculateSliceValue([systemData[id]], {
        ...valueConfig,
        equidistantIndices: [],
        mecatolPathIndices: [],
      });
    const values = new globalThis.Map(pool.map((id) => [id, valueOf(id)]));

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let slices = fixedSlices;
      if (!slices) {
        const shuffled = shuffle(pool);
        const allowedLegendaries = shuffled
          .filter((id) => isLegendary(systemData[id]))
          .slice(0, maxLegendaries);
        const eligible = shuffled.filter(
          (id) =>
            maxLegendaries === Infinity ||
            !isLegendary(systemData[id]) ||
            allowedLegendaries.includes(id),
        );
        const reds = eligible.filter(isRed);
        const blues = eligible.filter((id) => !isRed(id));
        const minExtraRed = Math.max(
          0,
          (size - min) * sliceCount - blues.length,
        );
        const maxExtraRed = Math.min(
          (max - min) * sliceCount,
          reds.length - min * sliceCount,
        );
        if (minExtraRed > maxExtraRed) continue;
        const extraRed =
          minExtraRed +
          Math.floor(Math.random() * (maxExtraRed - minExtraRed + 1));
        const redCounts = shuffle(
          Array.from(
            { length: sliceCount },
            (_, i) => min + Number(i < extraRed),
          ),
        );
        const countRed = min * sliceCount + extraRed;
        const chosenReds = reds.slice(0, countRed);
        const chosenBlues = blues.slice(0, size * sliceCount - countRed);
        const deal = dealSlices(
          chosenReds,
          chosenBlues,
          redCounts,
          (id) => values.get(id)!,
        );
        if (!deal) continue;
        const mostAnomalies = Math.max(
          ...deal.map((slice) => slice.filter(isAnomaly).length),
        );
        const patterns = shuffle(
          anomalyPatterns.filter((slots) => slots.length >= mostAnomalies),
        );
        const homes = forcedSliceHomes && shuffle(forcedSliceHomes);
        for (const slots of patterns) {
          const arranged: SystemIds[] = [];
          for (const [i, slice] of deal.entries()) {
            for (let trial = 0; trial < 8; trial++) {
              const anomalySlots = shuffle(
                slots,
                slice.filter(isAnomaly).length,
              );
              const anomalies = shuffle(slice.filter(isAnomaly));
              const normal = shuffle(slice.filter((id) => !isAnomaly(id)));
              const placed = slice.map(
                (_, j) =>
                  (anomalySlots.includes(j) ? anomalies : normal).pop()!,
              );
              if (homes) {
                const blue = placed.findIndex(
                  (id) => !isRed(id) && !isAnomaly(id),
                );
                if (blue === -1 || anomalySlots.includes(8)) continue;
                placed[blue] = placed[8];
                placed[8] = factionSystems[homes[i]]!.id;
              }
              const systems = placed.map((id) => systemData[id]);
              const value = calculateSliceValue(systems, valueConfig);
              const { resources, influence, flex } =
                optimalStatsForSystems(systems);
              if (
                value < minValue ||
                value > maxValue ||
                resources + flex < minResources ||
                influence + flex < minInfluence ||
                qualityRules.some(
                  (rule, j) => i < requiredQuality[j] && !rule(placed),
                )
              )
                continue;
              arranged.push(placed);
              break;
            }
            if (arranged.length !== i + 1) break;
          }
          if (
            arranged.length === sliceCount &&
            (!existingMap ||
              validateLayout(existingMap, [...otherSlices, ...arranged])) &&
            special.every(
              (test, i) =>
                arranged.flat().filter((id) => test(systemData[id])).length >=
                minima[i],
            )
          ) {
            slices = arranged;
            break;
          }
        }
      }
      if (!slices) continue;
      if (!sharedOptions)
        return {
          slices,
          map: existingMap ?? generateEmptyMap(layout),
          valid: true,
        };

      const map = generateEmptyMap(layout);
      const used = new Set(slices.flat());
      const remaining = shuffle(pool.filter((id) => !used.has(id)));
      const anomalies = sliceAnomalyPositions(slices);
      const place = (idx: number, systemId: SystemId) => {
        map[idx] = { ...map[idx], type: "SYSTEM", systemId };
      };
      const locations = shuffle(sharedSystems);
      // Fill the most constrained shared positions first so open positions can
      // still take red anomalies when safe.
      locations.sort(
        (a, b) =>
          Number(neighbors[b].some((idx) => anomalies.has(idx))) -
          Number(neighbors[a].some((idx) => anomalies.has(idx))),
      );
      let legends = slices
        .flat()
        .filter((id) => isLegendary(systemData[id])).length;
      const fewestDraftedRed = slices
        .map((slice) => slice.filter(isRed).length)
        .sort((a, b) => a - b)
        .slice(0, layout.numPlayers)
        .reduce((a, b) => a + b, 0);
      let redsNeeded = Math.max(
        0,
        largeDraftMinRed(layout.numPlayers) - fewestDraftedRed,
      );
      for (const idx of locations) {
        const candidates = remaining.filter(
          (id) =>
            (legends < maxLegendaries || !isLegendary(systemData[id])) &&
            (!isAnomaly(id) ||
              !neighbors[idx].some((adj) => anomalies.has(adj))) &&
            isPlacementLegal(
              map,
              idx,
              id,
              adjacency,
              isNucleus
                ? { anomalies: true, wormholes: ["ALPHA", "BETA"] }
                : ANOMALY_RULES,
            ),
        );
        const preferRed =
          redsNeeded > 0 && Math.random() < redsNeeded / locations.length + 0.4;
        const preferred = candidates.filter((id) => isRed(id) === preferRed);
        const choices = preferred.length ? preferred : candidates;
        const id =
          isNucleus
            ? spreadWormholes(choices, map, idx)
            : choices[0];
        if (!id) break;
        place(idx, id);
        remaining.splice(remaining.indexOf(id), 1);
        if (isLegendary(systemData[id])) legends++;
        if (isRed(id)) redsNeeded--;
      }
      const coreValues = layout.coreSlicePositions?.map((positions) => {
        const systems = positions
          .map((idx) => map[idx])
          .flatMap((tile) =>
            tile.type === "SYSTEM" ? [systemData[tile.systemId]] : [],
          );
        return calculateSliceValue(systems, {
          ...config.sliceValueModifiers,
          ...CORE_SLICE_VALUE_CONFIG,
          mecatolPathIndices: LARGE_NUCLEUS_PATH,
        });
      });
      const balancedCore =
        !coreValues ||
        (Math.min(...coreValues) >= 3 &&
          Math.max(...coreValues) - Math.min(...coreValues) <= 6);
      if (
        !locations.every((idx) => map[idx].type === "SYSTEM") ||
        (locations.length > 0 && redsNeeded > 0) ||
        !balancedCore
      )
        continue;

      if (minorFactionPool) {
        const factions = shuffle(minorFactionPool);
        for (const idx of shuffle(minorFactionSlots)) {
          const canPlaceAnomaly = !neighbors[idx].some((neighbor) =>
            anomalies.has(neighbor),
          );
          const choice = factions.findIndex((faction) => {
            const id = factionSystems[faction]!.id;
            return (
              (!isAnomaly(id) || canPlaceAnomaly) &&
              isPlacementLegal(map, idx, id, adjacency, ANOMALY_RULES)
            );
          });
          if (choice === -1) break;
          const [faction] = factions.splice(choice, 1);
          place(idx, factionSystems[faction]!.id);
        }
        if (minorFactionSlots.some((idx) => map[idx].type !== "SYSTEM"))
          continue;
      }

      if (validateLayout(map, slices)) {
        return { slices, map, valid: true };
      }
    }
  }

  return {
    validateLayout,
    generateSlices: (
      count: number,
      pool: SystemIds,
      config?: SliceGenerationConfig,
    ) => roll(count, pool, config)?.slices,
    generateSlicesForMap: (
      count: number,
      pool: SystemIds,
      config: SliceGenerationConfig,
      map: Map,
      otherSlices?: SystemIds[],
    ) => roll(count, pool, config, { existingMap: map, otherSlices })?.slices,
    generateMap: (
      settings: DraftSettings,
      pool: SystemIds,
      factionPool?: FactionId[],
    ) => {
      const mode = settings.minorFactionsMode?.mode;
      const eqMode = isEq ? mode : undefined;
      let eqFactionPool: FactionId[] | undefined;
      if (eqMode === "random") {
        const count = layout.minorFactionsEqPositions?.length ?? 0;
        eqFactionPool = [...new Set(factionPool)].filter(
          (id) => factionSystems[id],
        );
        if (eqFactionPool.length < count) return undefined;
      }
      return roll(
        settings.numSlices,
        pool,
        {
          ...settings.sliceGenerationConfig,
          hasMinorFactions:
            !!mode || settings.sliceGenerationConfig?.hasMinorFactions,
          minorFactionPool: factionPool,
        },
        {
          shared: {
            fixedSlices: settings.presetSlices,
            minorFactionPool: eqFactionPool,
            keepOpen: eqMode === "sharedPool" || eqMode === "separatePool",
          },
        },
      );
    },
  };
}

function spreadWormholes(choices: SystemIds, map: Map, idx: number) {
  const first = choices[0];
  if (!first) return undefined;
  const wormholes = systemData[first].wormholes;
  if (!wormholes.includes("ALPHA") && !wormholes.includes("BETA")) return first;
  const closeToMatching = map.some(
    (tile) =>
      tile.type === "SYSTEM" &&
      axialDistance(tile.position, map[idx].position) < 3 &&
      systemData[tile.systemId].wormholes.some((hole) =>
        wormholes.includes(hole),
      ),
  );
  return closeToMatching
    ? (choices.find((id) => systemData[id].wormholes.length === 0) ?? first)
    : first;
}
