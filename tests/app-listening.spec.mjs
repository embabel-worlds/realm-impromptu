/*
 * The page's own behaviour against a stub gateway: no appliance, no key, no model. What it guards is
 * that Enter sends, and that the listening record is saved by the page. The realm's handlers run
 * captured and cannot write, so a star routed through one fails however good its code is.
 */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const HTML = readFileSync(new URL("../apps/impromptu.html", import.meta.url), "utf8");
const GATEWAY = `
  window.calls = [];
  const log = (name, reply) => (args) => { window.calls.push({ name, args }); return Promise.resolve(reply); };
  const wiki = (title, extract, description) => ({ type: "standard", title, extract, description, content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/x" } } });
  window.embabel = { views: { invoke: (name) => Promise.resolve({ rows: name === "ComposerLineage" ? [] : name === "ComposersOfEra"
    ? Array.from({ length: 40 }, (_, i) => ({ Composer: "Composer " + i, ShortName: "C" + i, Born: "1700-01-01", Died: "1760-01-01", ComposerId: String(i) })) : [
    { Work: "String Quartet no. 2", Composer: "Carter", Genre: "Chamber", WorkId: "77", ComposerId: "9", Recording: "https://www.youtube.com/watch?v=abcdefghijk", Performance: "Juilliard" } ] }) } };
  const query = (args) => {
    window.calls.push({ name: "query", args });
    const c = args.cypher || "";
    if (/RETURN me\\.id AS id/.test(c)) return Promise.resolve({ rows: [{ id: "me-1", name: "Rod" }] });
    if (/:RATED\\]/.test(c) && /LIMIT 40/.test(c)) return Promise.resolve({ rows: [{ composer: "Mahler", title: "Symphony no. 6", rating: 10 }] });
    return Promise.resolve({ rows: [] });
  };
  window.gateway = {
    kg: { query },
    repository: { createEntry: log("createEntry", { id: "e1" }) },
    openopus: { composerByIds: log("composerByIds", { composers: [{ id: "9", complete_name: "Elliott Carter", birth: "1908-01-01", death: "2012-01-01", epoch: "20th Century" }] }) },
    wikipedia: {
      search: log("search", { pages: [{ key: "SQ3", title: "String Quartet No. 3 (Carter)" }, { key: "SQ2", title: "String Quartet No. 2 (Carter)" }] }),
      getSummary: (a) => Promise.resolve(a.title === "Elliott Carter" ? wiki("Elliott Carter", "Carter was an American modernist composer.", "American composer")
        : a.title === "SQ2" ? wiki("String Quartet No. 2 (Carter)", "The Second Quartet by Elliott Carter was completed in 1959.") : wiki("wrong", "The Third, by Carter.")),
    },
    brave: { webSearch: log("webSearch", { web: { results: [] } }) },
    impromptu: {
      guides: log("guides", [{ name: "Maestro", tagline: "Opinions", isDefault: true }]),
      askMaestro: log("askMaestro", { guideName: "Maestro", answer: "Mahler's Seventh.", grounding: null }),
    },
  };`;

const open = async (page) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.endsWith("/impromptu.html")) return route.fulfill({ contentType: "text/html", body: HTML });
    if (url.endsWith("/gateway.js")) return route.fulfill({ contentType: "text/javascript", body: GATEWAY });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://realm.test/impromptu.html");
};
const calls = (page, name) => page.evaluate((n) => window.calls.filter((c) => c.name === n), name);

test("Enter sends the question, with the listener's record, and empties the box", async ({ page }) => {
  await open(page);
  const box = page.locator("#guideInput");
  await box.fill("I love Mahler 6");
  await box.press("Enter");
  await expect(page.locator("#thread")).toContainText("Mahler's Seventh.");
  await expect(box).toHaveValue("");
  const [call] = await calls(page, "askMaestro");
  expect(call.args.question).toBe("I love Mahler 6");
  expect(call.args.record.ratings).toEqual([{ composer: "Mahler", title: "Symphony no. 6", rating: 10 }]);
});

test("Shift+Enter starts a new line and sends nothing", async ({ page }) => {
  await open(page);
  const box = page.locator("#guideInput");
  await box.fill("one");
  await box.press("Shift+Enter");
  await box.pressSequentially("two");
  await expect(box).toHaveValue("one\ntwo");
  expect(await calls(page, "askMaestro")).toEqual([]);
});

const find = async (page) => {
  await open(page);
  await page.locator("#askGo").click();
  await expect(page.locator("#askOut .card")).toHaveCount(1);
};

test("pressing play explains who wrote it and what it is, beside the player", async ({ page }) => {
  await find(page);
  await page.locator("#askOut").getByRole("button", { name: "Listen" }).click();
  const about = page.locator("#about");
  await expect(about).toContainText("Elliott Carter");
  await expect(about).toContainText("1908–2012 · 20th Century");
  await expect(about).toContainText("American modernist composer");
  await expect(about).toContainText("completed in 1959");
  await expect(about).not.toContainText("The Third");
  await expect(about).toContainText("Mahler's Seventh.");
});

test("a star is saved by the page: the work, then the rating that points at it", async ({ page }) => {
  await find(page);
  await page.locator("#askOut").getByRole("button", { name: "Listen" }).click();
  await page.locator("#npActions .star").nth(8).click();
  await expect(page.locator("#npActions .rate-label")).toHaveText("9/10 ✓");
  const saved = (await calls(page, "createEntry")).map((c) => c.args);
  const listen = saved.find((e) => e.type === "MusicalListen");
  expect(listen.data).toMatchObject({ workId: "77", listenerId: "me-1", finished: false });
  const rated = saved.filter((e) => e.type !== "MusicalListen");
  expect(rated.map((e) => e.type)).toEqual(["MusicalWork", "MusicalWorkRating"]);
  expect(rated[1].data).toMatchObject({ ratingKey: "me-1::77", rating: 9 });
});

test("hearing it through updates the listen that play began", async ({ page }) => {
  await find(page);
  await page.locator("#askOut").getByRole("button", { name: "Listen" }).click();
  await page.getByRole("button", { name: "I heard it through" }).click();
  await expect(page.locator("#npActions")).toContainText("Heard through ✓");
  const listens = (await calls(page, "createEntry")).map((c) => c.args.data).filter((d) => d.listenKey);
  expect(listens.map((l) => l.finished)).toEqual([false, true]);
  expect(listens[0].listenKey).toBe(listens[1].listenKey);
});

test("clicking a composer shows them where the list was, in view, and the list comes back", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Browse the catalogue" }).click();
  await page.locator("#eraGo").click();
  await page.locator("#eraOut .card").nth(1).click();
  await expect(page.locator("#composerOut .about")).toBeInViewport();
  await expect(page.locator("#composerOut .about")).toContainText("American modernist composer");
  await expect(page.locator("#composerOut")).toContainText("String Quartet no. 2");
  await expect(page.locator("#eraOut")).toBeHidden();
  await page.getByRole("button", { name: /All Baroque composers/ }).click();
  await expect(page.locator("#eraOut .card")).toHaveCount(40);
  await expect(page.locator("#eraOut")).toBeVisible();
});
