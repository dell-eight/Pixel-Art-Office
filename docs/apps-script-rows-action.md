# Apps Script: a `rows` action for the Scout

The studio's Scout checks a topic against the content sheet when the sheet's Apps Script web app can list its rows. The
script that is deployed today has the actions `headers`, `log` and `link` only, so the Scout falls back to the film folders
and the "already in the sheet" list in `docs/pocket-engineer-content-playbook.md`.

To let it read the sheet, add this action to the same `doPost(e)` handler (inside the existing `secret` check, next to
`headers`), then deploy a new version of the web app. It is read-only.

```js
if (body.action === 'rows') {
  const sh = SpreadsheetApp.getActive().getSheetByName('Content Schedule');
  const last = sh.getLastRow();
  // columns C, D, E from row 8: Video File, Topic, Hook (as in the playbook)
  const values = last >= 8 ? sh.getRange(8, 3, last - 7, 3).getValues() : [];
  return json({ ok: true, rows: values.filter(r => r[1]).map(r => ({ file: r[0], topic: r[1], hook: r[2] })) });
}
```

`json(...)` is whatever helper the script already uses to return its other answers (`{ ok: true, ... }`). The studio sends
`{ secret, action: "rows" }` exactly like the other actions.
