/*
 * The host lets a function call only the operations apis/apis.yml lists, so one it calls and the list
 * leaves out would fail there while every mocked test here still passed.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as handlers from "../wasm/handlers";
import { entityForTest } from "./realm-types";

/** The `operation-ids` listed for Open Opus, the one API the realm declares. */
const listed = (): string[] => {
  const ids = /^  name: openopus\n(?:  .*\n)*?  operation-ids:\n((?:    - .*\n?)+)/m.exec(readFileSync("apis/apis.yml", "utf8"))?.[1] ?? "";
  return [...ids.matchAll(/^    - (\w+)/gm)].map(([, id]) => id).sort();
};

describe("apis/apis.yml", () => {
  it("lists the Open Opus operations the functions call, and no other", async () => {
    const called = new Set<string>();
    const openopus = new Proxy({}, {
      get: (_target, operation) => async () => {
        called.add(String(operation));
        return {};
      },
    });
    const ctx = { gateway: { openopus } };
    await handlers.findComposersByIds({ ids: ["80"] }, ctx);
    await handlers.findComposersByName({ name: "Brahms" }, ctx);
    await handlers.findComposersOfEra({ eras: ["Romantic"] }, ctx);
    await handlers.findWorksOfComposer({ composerIds: ["80"] }, ctx);
    await handlers.popularComposers({}, ctx);
    await entityForTest(handlers.Work, { searchQuery: "Brahms Clarinet Quintet" }, ctx.gateway).details();
    expect(listed()).toEqual([...called].sort());
  });

  it("lists only operations openopus-openapi.json defines", () => {
    const spec = readFileSync("apis/openopus-openapi.json", "utf8");
    const defined = [...spec.matchAll(/"operationId": "(\w+)"/g)].map(([, id]) => id);
    expect(defined).toEqual(expect.arrayContaining(listed()));
  });
});
