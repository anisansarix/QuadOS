export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  if (process.env.JOBS_IN_PROCESS !== "true") {
    return;
  }

  const { bootstrapInProcessWorkers } = await import("@/server/jobs/bootstrap");
  await bootstrapInProcessWorkers();
}
