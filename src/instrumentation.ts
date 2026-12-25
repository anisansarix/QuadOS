export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    const { assertProductionEmailConfig } = await import("@/server/email");
    assertProductionEmailConfig();
  }
  if (process.env.JOBS_IN_PROCESS !== "true") {
    return;
  }

  const { bootstrapInProcessWorkers } = await import("@/server/jobs/bootstrap");
  await bootstrapInProcessWorkers();
}
