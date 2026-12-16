# Three.js WebGPU

Open [the harbour](http://127.0.0.1:5187/?scenario=merchant&engine=three-gpu&panel=0) with `mise run lab`. Check `window.engineLab.backend`. A browser without WebGPU keeps the WebGL canvas and reports `webgl-fallback`. The [adapter](live.mjs) keeps the game loop, Three.js scene, ray casting, HUD and saves. The [node materials](shaders.mjs) draw the terrain, water, foam, smoke, clothing and animated parts.

Run `mise exec -- node tools/engine-lab/three-gpu/check.mjs` to capture both renderers in `.lab/three-gpu/`. The check exercises animation, placement confirmation, picking and the fallback. Chrome on an Apple M4 completed the test with hardware WebGPU and no shader validation errors.

## Where the images differ

- During a street tour, roofs can hide the traveller. The WebGL renderer cuts a dithered opening through the roof. The WebGPU version needs a node material for this effect.
- WebGPU uses the built-in shadow filter. Check for shimmer during a pan, especially around crates. The game's fixed filter only applies to WebGL.
- The night sky uses one-pixel stars. Larger stars would need sprites or quads.

## When upgrading Three.js

Vite can load different copies of the light classes from `three` and `three/webgpu`. The lab copies the node registrations so existing lights illuminate the scene. The adapter also forwards shadow updates to the sun and makes Three.js r187 fetch the limb matrices from the bone texture during shadow passes. Check these assumptions on each upgrade. An unlit scene or an empty shader uniform buffer can leave the island dark even while the frame counter advances.
