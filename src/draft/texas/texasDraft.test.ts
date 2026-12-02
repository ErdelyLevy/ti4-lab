import { expect, test } from "vitest";
import { systemData } from "~/data/systemData";
import { draftStore } from "~/draftStore";
import { useDraftSetup } from "~/routes/draft/prechoice/-store";
import type { Draft, DraftSettings, DraftType } from "~/types";
import { withDraftOrder } from "~/utils/draftOrder.server";
import { getSystemPool } from "~/utils/system";
import { generateEmptyMap } from "~/utils/map";
import {
  getCurrentPlaceableRing,
  getPlaceableTileIndices,
} from "~/utils/texasMapBuild";
import { buildInitialTexasDraft } from "../buildInitialDraft";
import { draftConfig } from "../draftConfig";
import { LARGE_6P_TYPES } from "../large6p/config";
import {
  applyTexasFactionCommit,
  applyTexasTileCommit,
  rebuildTexasDraftState,
} from "./texasDraft";
import {
  getTexasSlotCounts,
  getTexasTilePhaseColor,
  getTexasTilePhases,
  isTexasTilePhase,
} from "./texasCompatibility";

const players = Array.from({ length: 6 }, (_, id) => ({
  id,
  name: `Player ${id + 1}`,
}));

test("the setup screen accepts Texas style for all three Large maps", () => {
  const original = useDraftSetup.getState();
  try {
    for (const type of LARGE_6P_TYPES) {
      useDraftSetup.getState().map.setSelectedMapType(type);
      useDraftSetup.getState().setDraftMode("texasStyle");
      expect(useDraftSetup.getState().draftMode).toBe("texasStyle");
    }
  } finally {
    useDraftSetup.setState(original, true);
  }
});

function settings(type: DraftType): DraftSettings {
  return {
    type,
    draftGameMode: "texasStyle",
    factionGameSets: ["base", "pok"],
    tileGameSets: ["base", "pok"],
    numFactions: 6,
    numSlices: 6,
    draftSpeaker: false,
    draftPlayerColors: false,
    randomizeMap: false,
    randomizeSlices: false,
    allowHomePlanetSearch: false,
    allowEmptyTiles: false,
  };
}

test.each(LARGE_6P_TYPES)(
  "%s completes Texas hands, passes and all four rings",
  (type) => {
    const config = settings(type);
    expect(
      getTexasSlotCounts(type, getSystemPool(config.tileGameSets)),
    ).toMatchObject({
      openSlots: 54,
      dealtTiles: 54,
      supported: true,
      enoughTiles: true,
    });
    const initial = buildInitialTexasDraft(config, players);
    expect(initial).toBeDefined();
    const draft: Draft = withDraftOrder(initial!);
    for (const { id } of players) {
      expect(draft.texasDraft!.tileHands!.blue[id]).toHaveLength(6);
      expect(draft.texasDraft!.tileHands!.red[id]).toHaveLength(3);
    }
    const phases = draft.pickOrder
      .filter((pick) => typeof pick !== "number")
      .map((pick) => pick.phase);
    expect(phases).toEqual(["texasFaction", ...getTexasTilePhases(type)]);
    expect(phases).toHaveLength(8);
    expect(draft.pickOrder).toHaveLength(62);
    for (const phase of phases) {
      if (isTexasTilePhase(phase)) {
        const hands =
          draft.texasDraft!.tileHands![getTexasTilePhaseColor(phase)];
        const picks = players.map(({ id }) => ({
          playerId: id,
          value: hands[id][0],
        }));
        applyTexasTileCommit(draft, phase, picks);
        draft.selections.push({
          type: "COMMIT_SIMULTANEOUS",
          phase,
          selections: picks,
        });
      } else if (phase === "texasFaction") {
        const picks = players.map(({ id }) => ({
          playerId: id,
          value: draft.texasDraft!.factionOptions![id][0],
        }));
        draft.selections.push({
          type: "COMMIT_SIMULTANEOUS",
          phase,
          selections: applyTexasFactionCommit(draft, picks),
        });
      }
    }
    const hands = draft.texasDraft!.playerTiles!;
    expect(new Set(Object.values(hands).flat()).size).toBe(54);
    for (const hand of Object.values(hands)) {
      expect(hand.filter((id) => systemData[id].type === "BLUE")).toHaveLength(
        6,
      );
      expect(hand.filter((id) => systemData[id].type === "RED")).toHaveLength(
        3,
      );
    }
    rebuildTexasDraftState(draft);
    expect(draft.texasDraft!.playerTiles).toEqual(hands);

    draftStore.getState().draftActions.hydrate(type, type, draft);
    const rings = new Set<number>();
    while (true) {
      const state = draftStore.getState();
      const playerId = state.draft.pickOrder[state.draft.selections.length];
      if (playerId === undefined) break;
      if (typeof playerId !== "number")
        throw new Error("Expected a map build turn");
      const currentMap = state.draft.presetMap;
      rings.add(getCurrentPlaceableRing(currentMap));
      const hand = state.draft.texasDraft!.playerTiles![playerId];
      const choices = hand.map((id) => ({
        id,
        slots: getPlaceableTileIndices(currentMap, hand, id),
      }));
      const choice = choices.find((entry) => entry.slots.length > 0);
      expect(choice).toBeDefined();
      state.draftActions.placeTexasTile(playerId, choice!.slots[0], choice!.id);
      expect(draftStore.getState().draft.selections).toHaveLength(
        state.draft.selections.length + 1,
      );
    }
    const finished = draftStore.getState().draft;
    expect([...rings]).toEqual([1, 2, 3, 4]);
    expect(
      finished.presetMap.filter((tile) => tile.type === "OPEN"),
    ).toHaveLength(0);
    expect(
      Object.values(finished.texasDraft!.playerTiles!).every(
        (hand) => hand.length === 0,
      ),
    ).toBe(true);
  },
);

test("Texas keeps the original three-blue, two-red deal and rejects short Large pools", () => {
  const original = buildInitialTexasDraft(settings("milty"), players);
  expect(original?.texasDraft?.tileHands?.blue[0]).toHaveLength(3);
  expect(original?.texasDraft?.tileHands?.red[0]).toHaveLength(2);
  expect(getTexasTilePhases("milty")).toEqual([
    "texasBlueKeep1",
    "texasBlueKeep2",
    "texasRedKeep",
  ]);
  const short = {
    ...settings("miltyeq6plarge"),
    tileGameSets: ["base"],
  } satisfies DraftSettings;
  expect(
    getTexasSlotCounts(short.type, getSystemPool(short.tileGameSets))
      .enoughTiles,
  ).toBe(false);
  expect(buildInitialTexasDraft(short, players)).toBeUndefined();
});

test("Texas relaxes adjacency only when every tile in the hand is blocked", () => {
  const pool = getSystemPool(["base", "pok"]);
  const [alpha, adjacentAlpha] = pool.filter(
    (id) =>
      systemData[id].wormholes.includes("ALPHA") &&
      !systemData[id].anomalies.length,
  );
  const [anomaly, adjacentAnomaly] = pool.filter(
    (id) => systemData[id].anomalies.length && !systemData[id].wormholes.length,
  );
  const [ordinary, ...fillers] = pool.filter(
    (id) =>
      !systemData[id].anomalies.length && !systemData[id].wormholes.length,
  );
  const map = generateEmptyMap(draftConfig.milty6plarge);
  const firstRing = [adjacentAlpha, ...fillers.slice(0, 3), adjacentAnomaly];
  firstRing.forEach((systemId, i) => {
    const idx = i + 2;
    map[idx] = { ...map[idx], type: "SYSTEM", systemId };
  });
  expect(getPlaceableTileIndices(map, [alpha, anomaly], alpha)).toEqual([1]);
  expect(
    getPlaceableTileIndices(map, [alpha, anomaly, ordinary], alpha),
  ).toEqual([]);
  expect(
    getPlaceableTileIndices(map, [alpha, anomaly, ordinary], ordinary),
  ).toEqual([1]);
});
