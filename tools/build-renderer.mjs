// Build the Rust island renderer twice: a slim WebGPU module and a separate
// WebGL 2 fallback module that carries wgpu's GLSL translator.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const RENDERER_OUT = ".lab/renderer/";
export const RENDERER_PKG = ".lab/renderer/pkg/";

function run(command, ...args) {
  execFileSync(command, args, { stdio: "inherit" });
}

export function buildRenderer() {
  mkdirSync(RENDERER_PKG, { recursive: true });
  const target = "wasm32-unknown-unknown";
  const targetDir = RENDERER_OUT + "target";
  const compile = (output, profile, ...features) => {
    run(
      "cargo",
      "+1.97.1",
      "build",
      "--profile",
      profile,
      "--locked",
      "--manifest-path",
      "crates/renderer/Cargo.toml",
      "--target-dir",
      targetDir,
      "--lib",
      "--target",
      target,
      ...features,
    );
    run(
      "wasm-bindgen",
      "--target",
      "web",
      "--out-dir",
      RENDERER_PKG,
      "--out-name",
      output,
      `${targetDir}/${target}/${profile}/hafenkrone_renderer.wasm`,
    );
  };
  // Distinct Cargo profiles prevent simultaneous preview and regular builds
  // from overwriting each other's input to wasm-bindgen.
  compile("renderer_webgl", "webgl", "--no-default-features", "--features", "webgl");
  compile("renderer_webgpu", "release");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildRenderer();
}
