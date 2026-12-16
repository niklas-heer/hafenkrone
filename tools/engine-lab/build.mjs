import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { out } from "./extract.mjs";

export function run(command,...args) {
  execFileSync(command,args,{stdio:"inherit"});
}

export function cargo(name,action,...args) {
  cargoProfile(name, action, "release", ...args);
}

function cargoProfile(name, action, profile, ...args) {
  run("cargo","+1.97.1",action,"--profile",profile,"--locked","--manifest-path","tools/engine-lab/"+name+"/Cargo.toml",
    "--target-dir",out+name+"-target",...args);
}

export function buildWasm(name,module) {
  mkdirSync(out+"pkg",{recursive:true});
  const target = "wasm32-unknown-unknown";
  const compile = (output, profile, ...features) => {
    cargoProfile(name,"build",profile,"--lib","--target",target,...features);
    run("wasm-bindgen","--target","web","--out-dir",out+"pkg","--out-name",output,
      out+name+"-target/"+target+"/"+profile+"/"+module+".wasm");
  };
  // Only the fallback needs wgpu's GLSL translator. Keep it out of the
  // WebGPU startup module. Distinct Cargo profiles prevent simultaneous
  // preview and regular builds from overwriting each other's input to bindgen.
  if (name === "wgpu") compile("harbor_gl","webgl","--no-default-features","--features","webgl");
  compile(module, "release");
}
