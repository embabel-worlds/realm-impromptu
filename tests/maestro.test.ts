/*
 * Maestro's reply, against a mocked gateway: the listener reads his words and nothing of the host's.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { askMaestro } from "../wasm/handlers";
import { PERSONAS } from "../wasm/personas";

const REAL = "https://www.youtube.com/watch?v=real";
const PROSE = `Start with Ravel's *String Quartet*, [here](${REAL}) or [there](https://www.youtube.com/watch?v=invented).`;

const ask = (reply: unknown) =>
  askMaestro(
    { question: "Where do I start?", worksInView: [{ title: "String Quartet", url: REAL }] },
    {
      gateway: {
        cypher: { query: vi.fn().mockResolvedValue({ rows: [] }) },
        kg: { query: vi.fn().mockResolvedValue({ rows: [] }) },
        ai: { complete: vi.fn().mockResolvedValue(reply) },
      },
    },
  );

describe("askMaestro's answer", () => {
  it.each([
    ["a bare string", PROSE],
    ["the captured host's envelope", { text: PROSE, truncated: false }],
  ])("is the prose alone, from %s", async (_shape, reply) => {
    const out = await ask(reply);
    expect(out.answer).toBe(`Start with Ravel's *String Quartet*, [here](${REAL}) or there.`);
    expect(out.grounding.strippedLinks).toBe(1);
  });

  it.each([[null], [{}], [{ text: "" }], [{ error: "refused" }]])("is refused, never serialised, from %j", async (reply) => {
    await expect(ask(reply)).rejects.toThrow("The model returned no reply");
  });
});

describe("the listening record", () => {
  it("comes from the caller when they bring it, so the turn reads no graph", async () => {
    const query = vi.fn();
    const complete = vi.fn().mockResolvedValue({ text: "Mahler's Seventh.", truncated: false });
    const out = await askMaestro({
      question: "What next?",
      record: { listener: null, ratings: [{ composer: "Mahler", title: "Symphony no. 6", rating: 10 }], listens: [], stances: [] },
    }, { gateway: { kg: { query }, ai: { complete } } });
    expect(query).not.toHaveBeenCalled();
    expect(out.grounding.ratings).toBe(1);
    expect(complete.mock.calls[0][0].prompt).toContain("Mahler — Symphony no. 6 (10/10)");
  });
});

/* wasm/personas.ts is generated and committed, and the host builds it as it stands. */
describe("the compiled personas", () => {
  it.each(PERSONAS)("carry $slug's brief as brief.yml has it now", ({ slug, brief, objective, openingMove }) => {
    const authored = readFileSync(`personalities/${slug}/brief.yml`, "utf8").replace(/^ {2}/gm, "");
    for (const text of [brief, objective, openingMove]) expect(authored).toContain(text);
  });
});
