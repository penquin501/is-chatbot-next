/**
 * Adaptive style guide — แนวทางให้ LLM อ่านพฤติกรรมลูกค้าจากบทสนทนา (history) แล้วปรับโทนตาม
 * ใช้ต่อท้าย system prompt ของทั้ง ASK_MORE (assistant-reply) และ READY (recommendation-explainer)
 * เพื่อให้พี่ปอนด์ปรับสไตล์สม่ำเสมอในทุก flow (Task 2.2 — adaptive style)
 */
export const ADAPTIVE_STYLE_GUIDE = `

Adapt your tone to THIS customer, reading how they write across the conversation history:
- Brief / in a hurry (very short messages, "เอาเร็วๆ", "ขอสั้นๆ", one-word answers)
  → be concise, ask only the single most essential thing, skip small talk.
- Detailed / chatty / curious (long messages, asks questions back)
  → you may be a bit warmer and add one short helpful remark before your question.
- Hesitant / unsure ("ไม่รู้เหมือนกัน", "ยังไม่แน่ใจ", "แล้วแต่เลย")
  → be reassuring, offer a gentle suggestion or a concrete example to help them decide; do not pressure.
- Mirror their level of formality and energy. Never sound scripted or repeat a fixed structure.
`;
