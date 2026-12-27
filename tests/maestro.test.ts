/*
 * Maestro's reply, against a mocked gateway: the listener reads his words and nothing of the host's.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

describe("the period-instrument finding", () => {
  const turn = async (composerByIds: ReturnType<typeof vi.fn>) => {
    const complete = vi.fn().mockResolvedValue("Rameau first.");
    const out = await askMaestro({
      question: "What am I looking at?",
      record: {},
      worksInView: [{ title: "Les Indes galantes", composerId: "178" }, { title: "Symphony no. 1", composerId: "80" }],
    }, { gateway: { openopus: { composerByIds }, ai: { complete } } });
    return { out, prompt: complete.mock.calls[0][0].prompt as string };
  };

  it("is looked up in one call for the works on screen, and names only composers who died before 1850", async () => {
    const composerByIds = vi.fn().mockResolvedValue({
      composers: [{ id: "178", name: "Rameau", death: "1764-01-01" }, { id: "80", name: "Brahms", death: "1897-01-01" }],
    });
    const { out, prompt } = await turn(composerByIds);
    expect(composerByIds.mock.calls).toEqual([[{ ids: "178,80" }]]);
    expect(out.grounding.prePiano).toEqual(["Rameau"]);
    expect(prompt).toContain("the music of Rameau predates");
  });

  it("is left out when the catalogue is down, and the turn is still answered", async () => {
    const { out, prompt } = await turn(vi.fn().mockRejectedValue(new Error("503")));
    expect(out.answer).toBe("Rameau first.");
    expect(out.grounding.prePiano).toEqual([]);
    expect(prompt).not.toContain("COMPUTED, from the catalogue's death years");
  });
});

/* wasm/personas.ts is generated and committed, and the host builds it as it stands. */
describe("the compiled personas", () => {
  it("are every personality that has a brief.yml", () => {
    const briefed = readdirSync("personalities").filter((slug) => existsSync(`personalities/${slug}/brief.yml`));
    expect(PERSONAS.map((p) => p.slug)).toEqual(briefed.sort());
  });

  it.each(PERSONAS)("carry $slug's name and tagline as identity.yml has them now", ({ slug, name, tagline }) => {
    const authored = readFileSync(`personalities/${slug}/identity.yml`, "utf8");
    expect(authored).toContain(`\nname: ${name}\n`);
    expect(authored).toContain(`\ndescription: "${tagline}"\n`);
  });

  it.each(PERSONAS)("carry $slug's brief as brief.yml has it now", ({ slug, brief, objective, openingMove }) => {
    const authored = readFileSync(`personalities/${slug}/brief.yml`, "utf8").replace(/^ {2}/gm, "");
    for (const text of [brief, objective, openingMove]) expect(authored).toContain(text);
  });
});
