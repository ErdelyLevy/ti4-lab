import { draftConfig } from "~/draft/draftConfig";
import { isLargeDraft } from "~/draft/large6p/config";
import { systemData } from "~/data/systemData";
import { generateEmptyMap } from "~/utils/map";
import type { DraftType, SystemId, TexasTilePhase } from "~/types";

const bluePhases: TexasTilePhase[] = [
  "texasBlueKeep1",
  "texasBlueKeep2",
  "texasBlueKeep3",
  "texasBlueKeep4",
  "texasBlueKeep5",
];
const redPhases: TexasTilePhase[] = ["texasRedKeep1", "texasRedKeep"];
const tilePhases = [...bluePhases, ...redPhases];

export const getTexasHandSize = (type: DraftType) =>
  isLargeDraft(type) ? { blue: 6, red: 3 } : { blue: 3, red: 2 };

export function getTexasTilePhases(type: DraftType) {
  const { blue, red } = getTexasHandSize(type);
  return [...bluePhases.slice(0, blue - 1), ...redPhases.slice(-(red - 1))];
}

export function isTexasTilePhase(phase: string): phase is TexasTilePhase {
  return tilePhases.some((candidate) => candidate === phase);
}

export const getTexasTilePhaseColor = (phase: TexasTilePhase) =>
  phase.startsWith("texasBlue") ? "blue" : "red";

/**
 * Texas style deals a fixed hand per player, so the map must have exactly
 * that many open slots per player or the galaxy build can't be completed.
 */
export function getTexasSlotCounts(type: DraftType, pool?: SystemId[]) {
  const config = draftConfig[type];
  const openSlots = generateEmptyMap(config).filter(
    (tile) => tile.type === "OPEN",
  ).length;
  const handSize = getTexasHandSize(type);
  const blueNeeded = config.numPlayers * handSize.blue;
  const redNeeded = config.numPlayers * handSize.red;
  const dealtTiles = blueNeeded + redNeeded;
  const unique = pool ? [...new Set(pool)] : undefined;
  const enoughTiles =
    !unique ||
    (unique.filter((id) => systemData[id]?.type === "BLUE").length >=
      blueNeeded &&
      unique.filter((id) => systemData[id]?.type === "RED").length >=
        redNeeded);
  return {
    openSlots,
    dealtTiles,
    supported: openSlots === dealtTiles,
    enoughTiles,
    blueNeeded,
    redNeeded,
  };
}

export function supportsTexasStyle(type: DraftType): boolean {
  return getTexasSlotCounts(type).supported;
}
