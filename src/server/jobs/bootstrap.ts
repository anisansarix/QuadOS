import { startJobWorkers, stopJobWorkers } from "@/server/jobs/worker";

let signalsBound = false;

export async function bootstrapInProcessWorkers(): Promise<void> {
  await startJobWorkers();

  if (signalsBound) return;
  signalsBound = true;

  const onSignal = () => {
    void stopJobWorkers();
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
}
