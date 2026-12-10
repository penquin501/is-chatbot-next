import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const newChatSource = await readFile(
    new URL("../../components/new-chat.tsx", import.meta.url),
    "utf8"
);

test("the new-chat page never restores a session id from browser storage", () => {
    assert.doesNotMatch(
        newChatSource,
        /localStorage\.getItem\(["']currentSessionId["']\)/
    );
});

test("the new-chat page does not persist its active session as a future default", () => {
    assert.doesNotMatch(
        newChatSource,
        /localStorage\.setItem\(["']currentSessionId["']/
    );
});
