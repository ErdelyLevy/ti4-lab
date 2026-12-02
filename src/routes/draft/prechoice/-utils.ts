import type { ChoosableDraftType } from "./-maps";
import {
  DEFAULT_SLICE_SETTINGS,
  type SliceGenerationSettings,
  type SliceSettingsFormatType,
} from "~/draft/sliceSettings";
import type { FactionId, GameSet, SystemId } from "~/types";
import { draftConfig } from "~/draft";
import { getSystemPool } from "~/utils/system";
import { systemData } from "~/data/systemData";
import { isLargeDraft } from "~/draft/large6p/config";
import { largeDraftMinRed, largeDraftRedRange } from "~/draft/large6p/generate";
import { isLegendary } from "~/draft/helpers/sliceGeneration";

type SliceValueRange = {
  minSliceValue: number | undefined;
  maxSliceValue: number | undefined;
};

export const filterFactionList = (
  factions: FactionId[] | undefined,
  validPool: FactionId[],
): FactionId[] | undefined => {
  if (!factions) return undefined;
  const filtered = factions.filter((id) => validPool.includes(id));
  return filtered.length === 0 ? undefined : filtered;
};

const calculateSliceValueRange = (
  settings: { minSliceValue?: number; maxSliceValue?: number },
  hasMinorFactions: boolean,
): SliceValueRange => {
  const minSliceValue =
    hasMinorFactions && settings.minSliceValue
      ? settings.minSliceValue - 2
      : settings.minSliceValue;

  const maxSliceValue =
    hasMinorFactions && settings.maxSliceValue
      ? settings.maxSliceValue + 2
      : settings.maxSliceValue;

  return { minSliceValue, maxSliceValue };
};

// Determine which settings format to use based on map type
export function getSettingsFormatType(
  mapType: ChoosableDraftType,
): SliceSettingsFormatType | null {
  if (isLargeDraft(mapType)) return mapType;
  if (mapType.startsWith("miltyeq")) return "miltyeq";
  if (mapType.startsWith("milty")) return "milty";
  if (mapType.startsWith("heisen")) return "heisen";
  return null;
}

export const buildSliceGenerationConfig = (
  mapType: ChoosableDraftType,
  sliceSettings: Record<SliceSettingsFormatType, SliceGenerationSettings>,
  hasMinorFactions: boolean,
) => {
  const formatType = getSettingsFormatType(mapType);
  if (!formatType) return undefined;

  const settings = sliceSettings[formatType];
  const config = draftConfig[formatType];
  const isLarge = isLargeDraft(mapType);
  const { minSliceValue, maxSliceValue } = calculateSliceValueRange(
    settings,
    hasMinorFactions && !isLarge,
  );
  const disabledLimit = isLarge ? null : undefined;

  return {
    minSliceValue: minSliceValue ?? disabledLimit,
    maxSliceValue: maxSliceValue ?? disabledLimit,
    minOptimalInfluence: settings.minOptimalInfluence ?? disabledLimit,
    minOptimalResources: settings.minOptimalResources ?? disabledLimit,
    safePathToMecatol: settings.safePathToMecatol,
    centerTileNotEmpty: settings.centerTileNotEmpty,
    highQualityAdjacent: settings.highQualityAdjacent,
    numAlphas: settings.minAlphaWormholes,
    numBetas: settings.minBetaWormholes,
    minLegendaries: settings.minLegendaries,
    maxLegendaries: settings.maxLegendaries ?? disabledLimit,
    sliceValueModifiers: {
      entropicScarValue: settings.entropicScarValue,
      techValue: settings.techValue,
      hopesEndValue: settings.hopesEndValue,
      emelparValue: settings.emelparValue,
      industrexValue: settings.industrexValue,
      otherLegendaryValue: settings.otherLegendaryValue,
      tradeStationValue: settings.tradeStationValue,
      equidistantMultiplier: settings.equidistantMultiplier,
      supernovaOnPathPenalty: settings.supernovaOnPathPenalty,
      nebulaOnPathPenalty: settings.nebulaOnPathPenalty,
    },
    mecatolPathSystemIndices: config.mecatolPathSystemIndices,
    hasMinorFactions,
  };
};

type SliceTileRequirements = {
  total: number;
  red: number;
  blue: number;
};

/**
 * Heuristic slice cap rules.
 *
 * We intentionally keep this cheap and deterministic:
 * 1. Every map type has a fixed number of tiles per slice.
 * 2. Every map family also has a minimum red/blue mix that its generators aim for.
 * 3. The largest legal pool is the smallest of:
 *    - how many full slices the total tile count can fill
 *    - how many slices the red tile pool can support
 *    - how many slices the blue tile pool can support
 *
 * This is only a pool-size heuristic for the UI cap. It does not try to model
 * wormholes, legendaries, value constraints, or generator randomness.
 */
function getMinimumTileRequirementsPerSlice(
  mapType: ChoosableDraftType,
  hasMinorFactions: boolean,
): SliceTileRequirements {
  const total = draftConfig[mapType].numSystemsInSlice;

  if (mapType.startsWith("miltyeq")) {
    return hasMinorFactions
      ? { total, red: 2, blue: 2 }
      : { total, red: 1, blue: 3 };
  }

  if (mapType.startsWith("milty")) {
    return { total, red: 2, blue: 3 };
  }

  return { total, red: 1, blue: 2 };
}

function countTileColors(systemPool: SystemId[]) {
  const red = systemPool.filter((id) => systemData[id].type === "RED").length;
  return {
    total: systemPool.length,
    red,
    blue: systemPool.length - red,
  };
}

function getSliceCandidateUpperBound(
  mapType: ChoosableDraftType,
  systemPool: SystemId[],
  hasMinorFactions: boolean,
) {
  const pool = countTileColors(systemPool);
  const requirements = getMinimumTileRequirementsPerSlice(
    mapType,
    hasMinorFactions,
  );

  return Math.min(
    Math.floor(pool.total / requirements.total),
    Math.floor(pool.red / requirements.red),
    Math.floor(pool.blue / requirements.blue),
  );
}

export function getMaxAvailableSlices(
  mapType: ChoosableDraftType,
  tileGameSets: GameSet[],
  hasMinorFactions: boolean,
) {
  const systemPool = getSystemPool(tileGameSets);
  if (isLargeDraft(mapType)) {
    const { numPlayers, numSystemsInSlice, modifiableMapTiles, minorFactionsEqPositions } =
      draftConfig[mapType];
    const { total, red, blue } = countTileColors(systemPool);
    const range = largeDraftRedRange(mapType, hasMinorFactions);
    const shared = modifiableMapTiles.length -
      (hasMinorFactions ? minorFactionsEqPositions?.length ?? 0 : 0);
    const legends = countTileColors(
      systemPool.filter((id) => isLegendary(systemData[id])),
    );
    const legendBudget = Math.min(
      legends.total,
      DEFAULT_SLICE_SETTINGS[mapType].maxLegendaries ?? Infinity,
    );
    const usable = total - legends.total + legendBudget;
    // Extra draft candidates still use tiles. All seats must be able to
    // reach the red target even if players pick the slices with the fewest red tiles.
    for (
      let count = Math.floor((usable - shared) / numSystemsInSlice);
      count >= numPlayers;
      count--
    ) {
      for (
        let extraRed = 0;
        extraRed <= (range.max - range.min) * count;
        extraRed++
      ) {
        const sliceReds = range.min * count + extraRed;
        const fewestSeatedReds =
          range.min * numPlayers + Math.max(0, extraRed - (count - numPlayers));
        const minSharedReds = hasMinorFactions
          ? 0
          : Math.max(0, largeDraftMinRed(numPlayers) - fewestSeatedReds);
        for (
          let sharedReds = minSharedReds;
          sharedReds <= shared;
          sharedReds++
        ) {
          const reds = sliceReds + sharedReds;
          const blues = count * numSystemsInSlice + shared - reds;
          const legendsNeeded =
            Math.max(0, reds - (red - legends.red)) +
            Math.max(0, blues - (blue - legends.blue));
          if (reds <= red && blues <= blue && legendsNeeded <= legendBudget)
            return count;
        }
      }
    }
    return 0;
  }
  return getSliceCandidateUpperBound(mapType, systemPool, hasMinorFactions);
}
