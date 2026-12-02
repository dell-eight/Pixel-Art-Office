# Treatment v2: the Pocket Engineer Studio office, one open-plan floor (Lemo, "16-bit Pixel RPG" style)

Brief (from the user's reference screenshot): not nine separate boxes but **one living office**: a skyline behind tall windows, a wood
floor, a lounge, a kitchenette, plants and a grid of desks with people working. Each desk is a department and a real link.

Style: Lemo's *16-bit Pixel RPG*: a small native framebuffer (384 x 240, scaled with nearest-neighbour), one indexed palette, ordered
(Bayer) dither for every gradient, sprites with a 1 px ink outline, light from the upper left, no alpha blends. Brand colours stay the
accents: orange `#FF5A1F` (tags, badges, hover), electric blue `#168BFF` (screens), navy `#101827` (wall, outlines).
Game-grammar rule: **the UI is part of the world**: desk name tags are the little signposts, counts are orange alert badges, hover is the cursor frame.

## Layout (chosen after three sketches)

A. Nine boxed rooms (v1): readable, but cold and nothing is shared.  B. Open floor, desks in a 3 x 3 grid on the right, lounge and kitchen
on the left (chosen; closest to the reference and every desk stays a big tap target).  C. Long corridor: bad on a phone.

- Back wall (y 0-52): six tall windows over a dithered skyline, two layers of buildings, lit windows that flicker, drifting clouds, a wall clock, an EXIT sign, a wall screen.
- Left (x 0-128): lounge with rug, two sofas and a coffee table, whiteboard, floor lamp, plants; kitchenette (fridge, counters, coffee) and water cooler at the bottom.
- Right (x 132-384): nine desks. Each has a chair, a seated worker (two typing frames, a look per department), a monitor, a name tag and one standing prop.

| Desk | Standing prop | Idle motion |
|---|---|---|
| Director | trophy and pin-board | a card flutters |
| Research | bookshelf | a book glows |
| Scripts | lamp and paper stack | a page rises |
| Animation | big gear | the gear turns |
| Editing | timeline board and speaker | playhead moves |
| Thumbnails | easel with a picture | a sparkle |
| Publishing | calendar and mailbox | a paper plane flies |
| Analytics | bar screen and globe | bars change |
| Finance | coin stacks and a safe | a coin glints |

## Checks

One palette and one light direction; orange is the only accent; tags readable at 1x (3 x 5 caps); the same drawing code
(`src/components/studio/officeArt.ts`) runs in the app and the review frame.
