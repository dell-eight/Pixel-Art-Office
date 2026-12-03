# Apps Script: a `rows` action for the Scout

The studio's Scout checks a topic against the content sheet when the sheet's Apps Script web app can list its rows. The
script that is deployed today has the actions `headers`, `log` and `link` only, so the Scout falls back to the film folders
and the "already in the sheet" list in `docs/pocket-engineer-content-playbook.md`.

To let it read the sheet, add this action to the same `doPost(e)` handler (inside the existing `secret` check, next to
`headers`), then deploy a new version of the web app. It is read-only. The Scout reads `file`, `topic` and `hook`; the studio's **Sync from sheet** button (Calendar) reads the rest to fill the calendar and each video's Facebook / Instagram / TikTok posts. Use `getDisplayValues()` so dates arrive as `2026-12-02` text.

```js
if (body.action === 'rows') {
  const sh = SpreadsheetApp.getActive().getSheetByName('Content Schedule');
  const last = sh.getLastRow();
  // data starts at row 8; clean 14-column layout A..N:
  // A: Date | B: Slot | C: Topic | D: Hook / Shorts Title | E: Caption & Tags |
  // F: Facebook | G: Instagram | H: TikTok | I: YouTube |
  // J: Video | K: Thumbnail | L: Notes | M: Video Local Path | N: Thumb Local Path
  const values = last >= 8 ? sh.getRange(8, 1, last - 7, 14).getDisplayValues() : [];
  const formulas = last >= 8 ? sh.getRange(8, 1, last - 7, 14).getFormulas() : [];
  const urlOf = (f, v) => (String(f || '').match(/HYPERLINK\(\s*"([^"]+)"/i) || [])[1] || v;
  return json({ ok: true, rows: values.filter(r => r[2]).map((r, i) => ({
    date: r[0], slot: r[1], topic: r[2], hook: r[3], caption: r[4],
    tiktokCaption: r[4], igCaption: r[4], fbCaption: r[4],
    facebook: r[5], instagram: r[6], tiktok: r[7], youtube: r[8],
    file: urlOf(formulas[i][9], r[9]), thumbnail: urlOf(formulas[i][10], r[10]),
    notes: r[11], localPath: r[12], thumbLocalPath: r[13],
  })) });
}
```

`json(...)` is whatever helper the script already uses to return its other answers (`{ ok: true, ... }`). The studio sends
`{ secret, action: "rows" }` exactly like the other actions.
