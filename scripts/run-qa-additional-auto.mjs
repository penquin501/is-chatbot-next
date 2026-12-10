import { spawnSync } from "node:child_process";

const testFiles = [
    "src/modules/recommendation/business-dashboard-events.test.mjs",
    "src/modules/recommendation/business-dashboard-inventory.test.mjs",
    "src/modules/recommendation/business-dashboard-metrics.test.mjs",
    "src/modules/recommendation/business-evidence.test.mjs",
    "src/modules/recommendation/dealer-booking-api.test.mjs",
    "src/modules/recommendation/natural-language-booking.test.mjs",
    "src/modules/recommendation/profile-concurrency.test.mjs",
    "src/modules/recommendation/profile-event-reducer.test.mjs",
    "src/modules/recommendation/session-booking.test.mjs",
    "src/modules/recommendation/model-run-metrics.test.mjs",
    "src/modules/recommendation/evaluation/model-run-summary.test.mjs",
    "src/modules/recommendation/evaluation/actual-sale-checker.test.mjs",
    "src/modules/recommendation/evaluation/actual-sale-event-evidence.test.mjs",
    "src/modules/recommendation/evaluation/actual-sale-outcome-result.test.mjs",
    "src/modules/recommendation/evaluation/booking-intent-contract.test.mjs",
    "src/modules/recommendation/evaluation/booking-intent-policy.test.mjs",
    "src/modules/recommendation/evaluation/booking-intent-result.test.mjs",
    "src/modules/recommendation/evaluation/booking-intent-cost-estimator.test.mjs",
    "src/lib/supabase/authenticated-user.test.mjs",
    "src/lib/supabase/middleware-access-policy.test.mjs",
];

const result = spawnSync(process.execPath, ["--test", ...testFiles], {
    stdio: "inherit",
});

if (result.error) {
    console.error(result.error);
    process.exitCode = 1;
} else {
    process.exitCode = result.status ?? 1;
}
