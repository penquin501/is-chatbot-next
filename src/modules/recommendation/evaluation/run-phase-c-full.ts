export {};

process.env.WP5_PHASE_C_RUN_SCOPE = "full";
await import("./run-phase-c-pilot.ts");
