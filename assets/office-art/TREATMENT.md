# Treatment: the Pocket Engineer Studio office (Lemo, "16-bit Pixel RPG" style)

Brief: the pixel office that is the front door of the studio app. Nine departments, 3 x 3, each one a real module. A still scene with a
4-frame idle loop (workers type, screens and props move a little), not a film. Style: Lemo's *16-bit Pixel RPG*: a small native
framebuffer (here 320 x 192, scaled with nearest-neighbour), one indexed palette, ordered dither for gradients, sprites with a 1 px ink
outline, light from the upper left, no alpha blends. Palette is the brand: orange `#FF5A1F` (the one accent), electric blue `#168BFF`,
dark navy `#101827`, slate and warm white.

Game-grammar rule from STYLE.md applied here: **the UI is part of the world.** Name plates are game "signposts", counts are the little
orange alert badges a game puts on a building, and hover is the cursor frame around a room.

## Three candidate layouts

A. **Overworld towns**: nine small buildings on one green map joined by roads. Charming, but the buildings are tiny, the names do not
   fit, and nobody works inside them.
B. **Cutaway floor plan** (top-down, three-quarter): one building opened like a doll's house, nine rooms in a 3 x 3 grid with doorways
   onto a shared corridor. Each room has a desk, a worker and one unmistakable prop.
C. **Side-scroll corridor**: a long hall with nine doors. Reads well on a wide screen and badly on a phone, and cannot show all desks at once.

**Chosen: B.** All nine desks are visible at once, a room is a big tap target on a phone, and the workers can act (type, look at charts)
which A and C cannot show.

## Rooms and the prop that identifies each

| Room | Prop | Idle motion |
|---|---|---|
| Director's Desk | pin-board with cards, a gold trophy | a card flutters |
| Research | bookshelf, magnifier on the desk, book stack | a book glows |
| Scriptwriting | paper stack, desk lamp | a page slides up |
| Animation | big gear on the floor, cutaway poster | the gear turns |
| Editing | wall timeline with a playhead, speakers | the playhead moves |
| Thumbnails | easel with a framed picture | a sparkle on the frame |
| Publishing | wall calendar, mailbox | a paper plane flies across |
| Analytics | wall screen with bars and a line | the bars change |
| Finance | coin stacks, a safe | a coin glints |

Workers: same rig, six-colour shirt per department (the department's accent), two hairstyles, a silhouette mark each (a cap, glasses,
a headset, a bun). Seated behind the desk, facing the viewer; arms type in two frames.

## Checks (done with Lemo's still renderer)

- Looks like one world: one palette, one light direction, no blended colours.
- Each room is recognisable at a quarter of its size (the phone case).
- Orange is the only accent; blue is for screens and windows.
- The plates read at 1x: 3 x 5 pixel caps.
- The same drawing code runs in the web app (`src/components/studio/officeArt.ts`), so the review frames are what ships.
