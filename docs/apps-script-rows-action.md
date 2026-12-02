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
  // data starts at row 8; columns A..O: Date, Slot, Video File, Topic, Hook, TikTok / IG / Facebook captions,
  // Facebook, Instagram, TikTok status, Pinned Comment, Captions Ready, Notes, Local Path
  const values = last >= 8 ? sh.getRange(8, 1, last - 7, 15).getDisplayValues() : [];
  return json({ ok: true, rows: values.filter(r => r[3]).map(r => ({
    date: r[0], slot: r[1], file: r[2], topic: r[3], hook: r[4],
    tiktokCaption: r[5], igCaption: r[6], fbCaption: r[7],
    facebook: r[8], instagram: r[9], tiktok: r[10], notes: r[13], localPath: r[14],
  })) });
}
```

`json(...)` is whatever helper the script already uses to return its other answers (`{ ok: true, ... }`). The studio sends
`{ secret, action: "rows" }` exactly like the other actions.
