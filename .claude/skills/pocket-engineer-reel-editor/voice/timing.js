// Shared by the page (browser) and the build scripts (node). Pure functions, no I/O.
(function (root) {
  function tokenize(script) {
    const out = [];
    script.lines.forEach((ln, li) => ln.split(/\s+/).filter(Boolean).forEach((w) => out.push({ raw: w, line: li })));
    return out;
  }
  // words: [{text,s,e,line}] from words.json; lineStart[i] = first word start - 0.15 (house rule)
  function compute(script, words, endCard = 2.3) {
    const S = [];
    for (let i = 0; i < script.lines.length; i++) {
      const w = words.find((x) => x.line === i);
      S.push(i === 0 ? 0 : Math.max(0.1, w.s - 0.15));
    }
    const last = words[words.length - 1];
    const voiceEnd = last.e;
    const T = voiceEnd + 0.1 + endCard;
    return { S, voiceEnd, T, endStart: voiceEnd + 0.1 };
  }
  const api = { tokenize, compute };
  if (typeof module !== 'undefined') module.exports = api; else root.TIMING = api;
})(typeof window !== 'undefined' ? window : globalThis);
