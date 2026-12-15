import { scenarioFile } from "./scenarios.ts";
self.onmessage = ({ data }) => {
  try {
    postMessage({ raw: scenarioFile(data.id, data.seed) });
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
