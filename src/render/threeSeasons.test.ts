import * as THREE from "three";
import { expect, it } from "vitest";
import { DAYS_PER_YEAR, TICKS_PER_DAY } from "../engine/calendar.ts";
import { createInitialState } from "../engine/simulation.ts";
import { buildInstancedForest } from "./threeNature.ts";
import { disposeObject3D } from "./threeRenderer.ts";
import { colourSeasons } from "./threeSeasons.ts";
import { buildThreeTerrain, disposeTerrainRig } from "./threeTerrain.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

it("colours the island from its calendar without accumulating tint or changing the sea", () => {
  const town = createInitialState(1492);
  const rig = buildThreeTerrain(town);
  const bank = createPaintedMaterialBank();
  const trees = buildInstancedForest(town, bank, rig.sampleHeight);
  const sea = rig.waterMesh.geometry.getAttribute("color").array.slice();
  const meadow = rig.terrainMesh.geometry.getAttribute("color") as THREE.BufferAttribute;
  const oak = (trees.canopyGroup.children.find(c => c.name.includes("-oak-")) as THREE.Mesh)
    .geometry.getAttribute("color") as THREE.BufferAttribute;
  const paint = (day: number) => colourSeasons(day * TICKS_PER_DAY, rig, trees);
  paint(0);
  const green = meadow.array.slice();
  const leaves = oak.array.slice();
  const versions = [meadow.version, oak.version];
  paint(0);
  expect([meadow.version, oak.version]).toEqual(versions);
  paint(6);
  expect(meadow.array.some((v, i) => v !== green[i])).toBe(true);
  expect(oak.array.some((v, i) => i % 3 === 0 && v > leaves[i]!)).toBe(true);
  paint(9);
  expect(oak.array.some((v, i) => i % 3 === 2 && v > leaves[i]!)).toBe(true);
  paint(DAYS_PER_YEAR);
  expect(oak.array.every((v, i) => v === leaves[i])).toBe(true);
  expect(meadow.array.every((v, i) => v === green[i])).toBe(true);
  expect(rig.waterMesh.geometry.getAttribute("color").array.every((v, i) => v === sea[i])).toBe(true);

  // Rust renderer path can skip repainting terrain vertices while still tinting tree canopies.
  const terrainVersion = meadow.version;
  const oakVersion = oak.version;
  colourSeasons(6 * TICKS_PER_DAY, rig, trees, false);
  expect(meadow.version).toBe(terrainVersion);
  expect(oak.version).toBeGreaterThan(oakVersion);

  disposeObject3D(trees.group, collectBankMaterials(bank));
  disposeTerrainRig(rig);
  disposePaintedMaterialBank(bank);
});
