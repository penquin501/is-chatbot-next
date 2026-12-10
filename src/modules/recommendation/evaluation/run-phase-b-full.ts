export {};

process.env.WP5_PHASE_B_RUN_SCOPE = "full";

await import("./run-phase-b-pilot.ts");
