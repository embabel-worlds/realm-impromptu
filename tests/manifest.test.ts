/*
 * The host checks every handler call against dist/manifest.json, input and output, and refuses
 * one that does not match — and refuses outright a schema naming a type JSON Schema does not have.
 * So what the handlers send and what the manifest publishes must agree. Two ways they stopped
 * agreeing here: `recordListen`'s optional `finished` was published as `{ type: "undefined" }`
 * twice over, so every listen was refused before it was written, and Maestro's `conversation`
 * was published as a plain string while a turn with no conversation sends null.
 *
 * Each handler runs against a gateway answering with null in every field the catalogue or the graph
 * may leave empty, and what it sends is held to its published schema.
 *
 * dist/manifest.json is written by hand, so its names are held to wasm/handlers.ts too: a function or
 * a method can't be added, renamed or dropped in one alone.
 */
import { readFileSync } from "node:fs";
import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import * as handlers from "../wasm/handlers";
import { MusicalWork } from "../wasm/work";

type Entry = { namespace: string; name: string; onType?: string; className?: string; inputSchema: object; outputSchema: object };
const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8")) as { entries: Entry[] };
const { Work, ...functions } = handlers;
const verbs = functions as unknown as Record<string, (args: unknown, ctx: { gateway: object }) => Promise<unknown>>;
const ajv = new Ajv({ allErrors: true });

const entry = (name: string): Entry => {
  const e = manifest.entries.find((x) => x.namespace === "impromptu" && x.name === name);
  if (!e) throw new Error(`no manifest entry for impromptu.${name}`);
  return e;
};

/** Held to the published schema exactly as the host holds it: through JSON. */
const admitted = (schema: object, value: unknown): string[] => {
  const check = ajv.compile(schema);
  return check(JSON.parse(JSON.stringify(value ?? null))) ? [] : (check.errors ?? []).map((e) => `${e.instancePath} ${e.message}`);
};

const types = (schema: unknown): string[] =>
  !schema || typeof schema !== "object" ? []
    : Object.entries(schema).flatMap(([k, v]) => (k === "type" && (typeof v === "string" || Array.isArray(v)) ? [v].flat() : types(v)));

/** A composer and a work with every field the catalogue may leave out sent as null. */
const sparseComposer = { id: "1", name: null, complete_name: null, epoch: null, birth: null, death: null, portrait: null };
const sparseWork = { id: "9", title: null, subtitle: null, genre: null, popular: null, recommended: null };

const gateway = {
  openopus: {
    omnisearch: async () => ({ results: [{ composer: sparseComposer, work: null }] }),
    composerByIds: async () => ({ composers: [sparseComposer, null] }),
    composersByEpoch: async () => ({ composers: [sparseComposer] }),
    worksByGenre: async () => ({ composer: null, works: [sparseWork] }),
    popularComposers: async () => ({ composers: [sparseComposer] }),
  },
  kg: { query: async () => ({ rows: [{ id: null, name: null, knowledge: null, challenge: null, challengeNote: null }] }) },
  repository: { createEntry: async () => ({ id: "entry-1" }) },
  ai: { complete: async () => "Try the slow movement." },
};

describe("the published names", () => {
  it("are every exported function, in the impromptu namespace", () => {
    const listed = manifest.entries.filter((e) => e.namespace === "impromptu").map((e) => e.name);
    expect(listed.sort()).toEqual(Object.keys(functions).sort());
  });

  it("are every method of MusicalWork, on the exported class the namespace `work` reaches", () => {
    /* What a TypeScript `private` member leaves no trace of at run time. */
    const hidden = ["constructor", "api", "query", "currentUser"];
    const methods = Object.getOwnPropertyNames(MusicalWork.prototype).filter((m) => !hidden.includes(m));
    const listed = manifest.entries.filter((e) => e.namespace !== "impromptu");
    expect(listed.map((e) => e.name).sort()).toEqual([...methods, "neighbors"].sort());
    for (const e of listed) expect([e.namespace, e.onType, e.className]).toEqual([Work.name.toLowerCase(), MusicalWork.name, MusicalWork.name]);
    expect(Work.prototype).toBeInstanceOf(MusicalWork);
  });

  /* The host finds exports by scanning the text, and askMaestro's nested templates end what it can see. */
  it("come from exports the host can find: none is written after askMaestro", () => {
    const source = readFileSync("wasm/handlers.ts", "utf8");
    expect([...source.matchAll(/^export (?:(?:async )?function|class|const) (\w+)/gm)].at(-1)?.[1]).toBe("askMaestro");
  });
});

describe("the published schemas", () => {
  it("use only JSON Schema types", () => {
    const allowed = new Set(["null", "boolean", "object", "array", "number", "integer", "string"]);
    for (const e of manifest.entries) {
      expect(types(e.inputSchema).filter((t) => !allowed.has(t)), `${e.name} input`).toEqual([]);
      expect(types(e.outputSchema).filter((t) => !allowed.has(t)), `${e.name} output`).toEqual([]);
    }
  });

  it("compile, every one", () => {
    for (const e of manifest.entries) {
      expect(() => ajv.compile(e.inputSchema), `${e.name} input`).not.toThrow();
      expect(() => ajv.compile(e.outputSchema), `${e.name} output`).not.toThrow();
    }
  });
});

describe("each handler's call and reply, against its own schema", () => {
  it.each([
    ["findComposersByIds", { ids: ["1", "2"] }],
    ["findComposersByName", { name: "Buxtehude" }],
    ["findComposersOfEra", { eras: ["Baroque"] }],
    ["findWorksOfComposer", { composerIds: ["1"] }],
    ["popularComposers", {}],
    ["recordListen", { workId: "9", finished: true }],
    ["rateWork", { workId: "9", rating: 7 }],
    ["recordTaste", { kind: "instrument", value: "solo piano", stance: "curious" }],
    ["recordListenerLevel", { challenge: 6 }],
    ["askMaestro", { question: "What next?" }],
    ["guides", {}],
  ])("%s", async (name, args) => {
    const e = entry(name);
    expect(admitted(e.inputSchema, args), "input").toEqual([]);
    const reply = await verbs[name](args, { gateway });
    expect(admitted(e.outputSchema, reply), "output").toEqual([]);
  });
});
