export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  if (process.env.JOBS_IN_PROCESS !== "true") {
    return;
  }

  const { startJobWorkers, stopJobWorkers } = await import("@/server/jobs/worker");
  await startJobWorkers();

  const onSignal = () => {
    void stopJobWorkers();
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
}
