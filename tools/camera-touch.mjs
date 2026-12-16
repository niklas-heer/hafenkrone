import assert from "node:assert/strict";
import { frames } from "./browser-kit.mjs";

/** Exercise actual captured pointers, including the browser's synthetic click after a hold. */
export async function cameraTouch(page, tap) {
  const session = await page.context().newCDPSession(page);
  const input = (type, ...points) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: points.map(([x, y, finger], index) => ({ x, y, id: finger ?? index })),
  });
  const read = () => page.evaluate(() => JSON.parse(__hk.export()).lab.camera);
  const projected = () => page.evaluate(() => __hk.point(48, 50));
  try {
    await page.evaluate(() => {
      __hk.focus(__hk.buildings().find(b => b.type === "kontor").id);
      __hk.camera({ targetX: 50, targetZ: 50, distance: 22, yaw: 0, pitchOffset: 0 });
    });
    await frames(page);
    const { x, y } = await projected();
    const before = await page.evaluate(() => __hk.selected());
    await input("touchStart", [x - 55, y], [x + 55, y]);
    await input("touchMove", [x - 88, y - 3], [x + 88, y + 3]);
    await frames(page);
    const zoom = await read();
    assert.ok(zoom.distance < 15 && zoom.distance > 13);
    assert.equal(zoom.yaw, 0, "minor finger drift rotated the map");
    const anchor = await projected();
    assert.ok(Math.hypot(anchor.x - x, anchor.y - y) < 6, "pinch lost the ground beneath its midpoint");
    await input("touchMove", [x - 84, y - 26], [x + 84, y + 26]);
    await frames(page);
    const turned = await read();
    assert.ok(turned.yaw > 0 && turned.yaw < 0.2, "map should follow a clockwise twist without jumping");
    await input("touchEnd", [x + 84, y + 26, 1]);
    const start = await projected();
    await input("touchMove", [x - 4, y - 26]);
    await frames(page);
    const moved = await projected();
    // The projected marker sits slightly above the ground and behind the remaining finger.
    assert.ok(Math.abs(moved.x - start.x - 80) < 8, "one finger should continue panning after a pinch");
    await input("touchEnd");
    await frames(page);
    assert.equal(await page.evaluate(() => __hk.selected()), before, "lifting fingers closed the inspector");
    const initial = await read();

    const turn = '.camera-quick [data-action="rotate"][data-direction="1"]';
    const box = await page.locator(turn).boundingBox();
    assert.ok(box?.width >= 48 && box.height >= 48);
    assert.ok(await page.locator(".camera-quick button").evaluateAll(buttons => buttons.every(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.x + 2, rect.y + rect.height / 2));
    })), "inspector overlaps the camera controls");
    await input("touchStart", [box.x + box.width / 2, box.y + box.height / 2]);
    await page.waitForFunction(yaw => JSON.parse(__hk.export()).lab.camera.yaw > yaw + 0.05, initial.yaw);
    await page.evaluate(() => window.addEventListener("pointerup", () => {
      __hk.settle();
      window.releaseYaw = JSON.parse(__hk.export()).lab.camera.yaw;
    }, { once: true }));
    await input("touchEnd");
    await frames(page);
    await page.evaluate(() => __hk.settle());
    assert.equal((await read()).yaw, await page.evaluate(() => window.releaseYaw), "release added a second turn");
    await tap('.camera-quick [data-action="zoom"][data-direction="-1"]');
    await tap(".camera-options summary");
    await tap('.camera-more [data-action="tilt"][data-direction="1"]');
    await tap(".camera-options summary");
    await page.evaluate(() => __hk.settle());
    const adjusted = await read();
    assert.ok(adjusted.pitchOffset > initial.pitchOffset && adjusted.distance < initial.distance);
  } finally {
    await session.detach();
  }
}
