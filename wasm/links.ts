/**
 * Strip every markdown link whose URL was not handed to the model, leaving its text behind.
 *
 * This is a GUARANTEE rather than an instruction, and it exists because the instruction did not hold.
 * Asked for something to hear next, with no URL anywhere in its prompt and an explicit rule not to
 * invent one, the model returned three confident `youtube.com/watch?v=…` links it had made up — and
 * opened by narrating a search it had not run. A fabricated watch link is the worst output this realm
 * can produce: it looks exactly like a real one, it is the thing the listener clicks first, and the
 * realm's whole claim is that what it tells you is grounded.
 *
 * So the prose is filtered after the fact against the set of URLs that actually came from a search.
 * The link text survives as plain text — "the Arditti Quartet" is still useful to read and still a
 * true thing to say — and the surface attaches a real link of its own.
 */
export const stripUngroundedLinks = (
  markdown: string,
  allowed: Iterable<string>,
): { text: string; stripped: string[] } => {
  const ok = new Set(Array.from(allowed).filter(Boolean));
  const stripped: string[] = [];
  const text = String(markdown || "").replace(
    /\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g,
    (whole, label: string, url: string) => {
      if (ok.has(url)) return whole;
      stripped.push(url);
      /* Keep the words, drop the false promise. A bare label reads as prose, which it is. */
      return label || "";
    },
  );
  return { text, stripped };
};
