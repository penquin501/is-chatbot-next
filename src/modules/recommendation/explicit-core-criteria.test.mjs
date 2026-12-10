import assert from "node:assert/strict";
import test from "node:test";

import {
    hasExplicitCoreCriteria,
    recoverExplicitCoreCriteria,
} from "./explicit-core-criteria.ts";
import { validateProfileExtractionProposal } from "./profile-extraction-result.schema.ts";

function emptyProposal() {
    return {
        conversationAction: "provide_info",
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [
            {
                factor: "price",
                rawWeight: null,
                importance: "equal",
                source: "explicit",
                evidenceText: "ราคา",
                reason: "ผู้ใช้ระบุว่าราคาสำคัญ",
            },
            {
                factor: "mileage",
                rawWeight: null,
                importance: "equal",
                source: "explicit",
                evidenceText: "เลขไมล์",
                reason: "ผู้ใช้ระบุว่าเลขไมล์สำคัญ",
            },
        ],
        importanceResolution: "equal",
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria: {
            budgetMin: null,
            budgetMax: null,
            preferredBrands: [],
            avoidBrands: [],
            preferredBodyTypes: [],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
    };
}

test("recovers clear budget, preferred brand, and body type from one message", () => {
    const message =
        "กำลังหารถใช้ไปทำงาน งบไม่เกิน 600,000 บาท ชอบ Honda sedan ราคาและเลขไมล์สำคัญ";
    const recovered = recoverExplicitCoreCriteria(message, emptyProposal());
    const validated = validateProfileExtractionProposal(message, recovered);

    assert.equal(hasExplicitCoreCriteria(message), true);
    assert.equal(validated.legacyCriteria.budgetMax, 600000);
    assert.deepEqual(validated.legacyCriteria.preferredBrands, ["honda"]);
    assert.deepEqual(validated.legacyCriteria.preferredBodyTypes, ["sedan"]);
    assert.deepEqual(
        validated.changes.map((change) => change.field),
        ["budgetMax", "preferredBrands", "preferredBodyTypes"]
    );
});

test("does not recover an explicitly avoided brand as preferred", () => {
    const recovered = recoverExplicitCoreCriteria(
        "ไม่อยากได้ Toyota ขอรถเก๋งงบไม่เกิน 500,000 บาท",
        emptyProposal()
    );

    assert.deepEqual(recovered.legacyCriteria.preferredBrands, []);
    assert.equal(recovered.legacyCriteria.budgetMax, 500000);
    assert.deepEqual(recovered.legacyCriteria.preferredBodyTypes, ["sedan"]);
});
