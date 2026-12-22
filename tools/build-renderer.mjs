// Build the Rust island renderer twice: a slim WebGPU module and a separate
// WebGL 2 fallback module that carries wgpu's GLSL translator.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const RENDERER_OUT = ".lab/renderer/";
export const RENDERER_PKG = ".lab/renderer/pkg/";

function run(command, args, env = {}) {
  execFileSync(command, args, { stdio: "inherit", env: { ...process.env, ...env } });
}

export function buildRenderer() {
  mkdirSync(RENDERER_PKG, { recursive: true });
  const target = "wasm32-unknown-unknown";
  const targetDir = RENDERER_OUT + "target";
  const compile = (output, profile, env, ...features) => {
    run("cargo", [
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
    ], env);
    run("wasm-bindgen", [
      "--target",
      "web",
      "--out-dir",
      RENDERER_PKG,
      "--out-name",
      output,
      `${targetDir}/${target}/${profile}/hafenkrone_renderer.wasm`,
    ]);
  };
  // Distinct Cargo profiles prevent simultaneous preview and regular builds
  // from overwriting each other's input to wasm-bindgen.
  compile("renderer_webgl", "webgl", {}, "--no-default-features", "--features", "webgl");
  // Every browser with WebGPU also has vector instructions.
  compile("renderer_webgpu", "release", { CARGO_ENCODED_RUSTFLAGS: "-Ctarget-feature=+simd128" });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildRenderer();
}
