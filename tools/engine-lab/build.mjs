import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { out } from "./extract.mjs";

export function run(command,...args) {
  execFileSync(command,args,{stdio:"inherit"});
}

export function cargo(name,action,...args) {
  run("cargo","+1.97.1",action,"--release","--locked","--manifest-path","tools/engine-lab/"+name+"/Cargo.toml",
    "--target-dir",out+name+"-target",...args);
}

export function buildWasm(name,module) {
  mkdirSync(out+"pkg",{recursive:true});
  cargo(name,"build","--lib","--target","wasm32-unknown-unknown");
  run("wasm-bindgen","--target","web","--out-dir",out+"pkg",
    out+name+"-target/wasm32-unknown-unknown/release/"+module+".wasm");
}
