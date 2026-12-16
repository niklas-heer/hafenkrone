// Offline production tool. No provider or API key enters the browser build.
import { execFileSync } from "node:child_process";
import { mkdirSync, existsSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { positionals: [language, only], values } = parseArgs({
  allowPositionals: true, options: { voice: { type: "string", default: "Sadaltager" }, style: { type: "string" } },
});
if (!language || !/^[a-z]{2}(-[A-Z]{2})?$/.test(language)) throw Error("Provide a language code, e.g. en");
const { NARRATION } = await import("../src/i18n/" + language + "/narration.ts");
const token = process.env.OPENROUTER_API_KEY;
if (!token) throw Error("Set OPENROUTER_API_KEY for this command");
const style = values.style ?? (language === "en"
  ? "Speak in natural coastal British English. You are a kindly, weathered harbour master in your late fifties. Warm low voice, a wry smile, conversational and quietly expressive. Address one familiar captain on the quayside. Speak clearly at a relaxed, brisk pace. No music, no effects."
  : undefined);
if (!style) throw Error("Provide direction with --style");
const dir = "public/voice/" + language;
mkdirSync(dir, {recursive:true});
mkdirSync(".lab/voice", {recursive:true});
const jobs = Object.entries(NARRATION).flatMap(([event, lines]) =>
  lines.map((input, i) => ({event, input, id: event + "-" + i}))).filter(({id}) => !only || id === only);
if (!jobs.length) throw Error("Unknown clip");
async function record({event, input, id}) {
  const output = dir + "/" + id + ".mp3";
  if (!only && existsSync(output)) return;
  const urgent = event === "fire_started" ? " Sound urgent and call out to the crew." : "";
  const response = await fetch("https://openrouter.ai/api/v1/audio/speech", {
    method: "POST", signal: AbortSignal.timeout(90000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "google/gemini-3.8-flash-tts", input, voice: values.voice,
      instructions: style + urgent, response_format: "wav" }),
  });
  if (!response.ok) throw Error(id + " failed with HTTP " + response.status);
  const wav = Buffer.from(await response.arrayBuffer());
  if (wav.toString("ascii", 0, 4) !== "RIFF") throw Error("Missing WAV for " + id);
  const path = ".lab/voice/" + language + "-" + id;
  writeFileSync(path + ".wav", wav);
  execFileSync("ffmpeg", ["-loglevel","error","-y","-i",path+".wav","-af","loudnorm=I=-18:TP=-2:LRA=7",
    "-ar","24000","-ac","1","-b:a","80k","-map_metadata","-1",path+".mp3"]);
  const seconds = Number(execFileSync("ffprobe", ["-v","error","-show_entries","format=duration",
    "-of","csv=p=0",path+".mp3"],{encoding:"utf8"}));
  if (!(seconds > 0.6 && seconds < 12)) throw Error("Check duration for " + id);
  renameSync(path+".mp3",output);
  console.log(id, seconds.toFixed(2) + "s");
}
async function run() {
  while (jobs.length) await record(jobs.shift());
}
await Promise.all([run(), run()]);
