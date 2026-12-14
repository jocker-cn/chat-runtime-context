import type { WorkerReply, WorkerRequest } from "../workbench";
import { processChart, type ChartTask } from "./chartTask";

self.onmessage = async ({ data }: MessageEvent<WorkerRequest<ChartTask>>) => {
  const { id, input, mode } = data;
  try {
    const { output, transfer } = await processChart(input, mode === "worker-canvas");
    self.postMessage({ id, ok: true, output } satisfies WorkerReply, { transfer });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chart processing failed.";
    self.postMessage({ id, ok: false, error: message } satisfies WorkerReply);
  }
};
