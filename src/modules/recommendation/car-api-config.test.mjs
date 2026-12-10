import assert from "node:assert/strict";
import test from "node:test";

import {
    CarApiConfigurationError,
    normalizeCarApiUrl,
    resolveCarApiUrl,
} from "./car-api-config.ts";

test("uses localhost only outside production when no URL is configured", () => {
    assert.equal(
        resolveCarApiUrl({ configuredUrl: "", nodeEnv: "development" }),
        "http://localhost:3002"
    );
    assert.equal(
        resolveCarApiUrl({ configuredUrl: "", nodeEnv: "test" }),
        "http://localhost:3002"
    );
});

test("requires an explicit Car API URL in production", () => {
    assert.throws(
        () => resolveCarApiUrl({ configuredUrl: "", nodeEnv: "production" }),
        CarApiConfigurationError
    );
});

test("normalizes a configured production URL", () => {
    assert.equal(
        resolveCarApiUrl({
            configuredUrl: " https://cars.example.com/service/// ",
            nodeEnv: "production",
        }),
        "https://cars.example.com/service"
    );
});

test("rejects invalid or non-http URLs", () => {
    for (const value of ["not-a-url", "ftp://cars.example.com"]) {
        assert.throws(
            () => normalizeCarApiUrl(value),
            CarApiConfigurationError
        );
    }
});
