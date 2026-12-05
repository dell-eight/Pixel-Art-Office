# Pocket Engineer — topics for Mon 2026-12-21 to Sun 2026-12-27

First week under the 2026-12-21 rules: Discovery Engine script, 8-criterion scoring, either/or comment-prompt test.
Picked with `docs/pocket-engineer-content-playbook.md` §1–§3.

**Duplicate check (Step 0), 2026-12-06:** read the content sheet "Content Schedule" C8:D (rows 8–71, 64 rows, last
dated Sun 12-20) and listed `C:\PocketEngineer_Outputs\` (60 film folders). **None of the 21 objects below is in the
sheet or the outputs folder.** Near-misses checked and kept apart: gas stove ≠ piezo lighter (12-14) — the stove film
must not explain the igniter; train wheels ≠ car differential (12-17); push latch heart cam ≠ retractable pen rotating
cam (12-04). Re-run Step 0 on each topic right before production (Step 5).

Slot roles: 9 AM everyday curiosity (reach) · 2 PM unexpected engineering (shares) · 7 PM fascinating mechanism (follows).
Pillar mix: Everyday 3 · Hidden 5 · Knows 4 · Secrets 4 · Magic 5 (all ≥ 3; never more than two in a row in a day).
Score: Familiar / WOW / Curiosity / Visual / Depth / Accuracy / Simplicity / Shareability, 0–2 each, max 16.
Every pick has total ≥ 12 **and** WOW = Visual = Accuracy = 2.
Hook types used: Hidden question 4 · "You've used this 1,000 times" 4 · Invisible action 5 · Myth flip 3 ·
Design mystery 3 · Scale/number 2 (both numbers to verify).

## Comment-prompt experiment
- **A = either/or** ("X or Y, which should we slice open next? 👇"), 11 posts. **B = control**
  ("What machine should we slice open next? 👇", the prompt used through 12-20), 10 posts.
- A/B alternate post by post, so each slot gets both across the week (9 AM: 4 A / 3 B · 2 PM: 3 A / 4 B ·
  7 PM: 4 A / 3 B). Every post this week uses the new script structure, so A vs B inside this week isolates the prompt;
  12-21+ B posts vs 12-14..12-20 posts isolates the script structure.
- Both options in an A prompt are real candidates (not in the sheet); the winner by comment votes goes to the top of §6.
- Record in `post.json`: `comment_prompt_type` (`either_or` | `open`) and `comment_prompt` (exact text).
  Measure comments per 1k views at 48 h and 7 days, per platform.

## The week

| Date | Slot | Category | Pillar | Topic | Hook | Hook type | Score (F W C V D A S Sh) | Prompt |
|---|---|---|---|---|---|---|---|---|
| Mon 12-21 | 9 AM | Household | Everyday | Gas stove flame-safety valve (thermocouple) | "Why does this gas stove make you hold the knob down?" | Hidden question | 15 (2 2 2 2 2 2 2 1) | A: "Gas water heater or kitchen range hood, which should we slice open next? 👇" |
| Mon 12-21 | 2 PM | Mechanism | Hidden | Office chair gas lift | "You sit on this every day. It's holding you up with compressed gas." | 1,000 times | 15 (2 2 2 2 2 2 1 2) | B |
| Mon 12-21 | 7 PM | Surprising science | Hidden | Aerosol spray can (liquefied propellant) | "This spray can isn't full of compressed air. It's full of a liquid that boils when you spray." | Myth flip | 15 (2 2 2 2 2 2 2 1) | A: "Whipped-cream canister or bike pump, which should we slice open next? 👇" |
| Tue 12-22 | 9 AM | Technology | Knows | Optical mouse | "Your mouse takes thousands of photos every second." | Scale / number | 15 (2 2 2 2 2 2 2 1) | B |
| Tue 12-22 | 2 PM | Everyday objects | Secrets | Bike reflector (corner cubes) | "Why does a bike reflector send your headlight straight back to you?" | Design mystery | 15 (2 2 2 2 2 2 2 1) | A: "Day-night rear-view mirror or windshield rain sensor, which should we slice open next? 👇" |
| Tue 12-22 | 7 PM | Engineering mystery | Secrets | Train wheels are cones | "A train's wheels are locked to one axle. So how does it take a curve?" | Hidden question | 15 (1 2 2 2 2 2 2 2) | B |
| Wed 12-23 | 9 AM | Household | Knows | Digital bathroom scale (load cells) | "How does your scale know your weight? Its metal bends." | Hidden question | 15 (2 2 2 2 2 2 2 1) | A: "Car fuel gauge or electricity meter, which should we slice open next? 👇" |
| Wed 12-23 | 2 PM | Physics | Magic | Laptop heat pipe | "You use this laptop every day. Inside, water is boiling to keep it cool." | 1,000 times | 15 (2 2 2 2 2 2 1 2) | B |
| Wed 12-23 | 7 PM | Amazing machines | Magic | Self-balancing hoverboard | "No handlebar, no buttons. So how does a hoverboard know where you want to go?" | Hidden question | 15 (1 2 2 2 2 2 2 2) | A: "Drone or electric scooter, which should we slice open next? 👇" |
| Thu 12-24 | 9 AM | Transportation | Knows | Traffic-light inductive loop | "Those cut lines in the road are how the traffic light knows you're waiting." | Invisible action | 15 (2 2 2 2 2 2 1 2) | B |
| Thu 12-24 | 2 PM | Mechanism | Magic | Roller-coaster anti-rollback | "That clack-clack on the way up isn't the chain. It's the safety catch." | Myth flip | 15 (1 2 2 2 2 2 2 2) | A: "Drop-tower magnetic brakes or bumper cars, which should we slice open next? 👇" |
| Thu 12-24 | 7 PM | Hidden technology | Hidden | Phone camera autofocus (voice-coil motor) | "Every time your phone camera focuses, a magnet pushes the lens." | Invisible action | 14 (2 2 2 2 2 2 1 1) | B |
| Fri 12-25 | 9 AM | Everyday objects | Everyday | Pop-up toaster (electromagnet hold) | "You push this lever every morning. A magnet is what holds it down." | 1,000 times | 15 (2 2 2 2 2 2 2 1) | A: "Hair dryer or electric blanket, which should we slice open next? 👇" |
| Fri 12-25 | 2 PM | Science | Knows | Pulse oximeter | "This clip reads the oxygen in your blood by shining light through your finger." | Invisible action | 14 (1 2 2 2 2 2 1 2) | B |
| Fri 12-25 | 7 PM | Mind-blowing facts | Magic | Thermal inkjet printer | "This printer fires every dot of ink with a bubble of boiling ink." | Invisible action | 15 (1 2 2 2 2 2 2 2) | A: "Laser printer or barcode scanner, which should we slice open next? 👇" |
| Sat 12-26 | 9 AM | Household | Everyday | Sensor faucet (pilot-operated valve) | "This tiny battery can't hold back your water. So the water holds itself shut." | Invisible action | 14 (2 2 2 2 2 2 1 1) | B |
| Sat 12-26 | 2 PM | Experiments | Secrets | Flexible fridge magnet (one-sided field) | "Flip a fridge magnet over and it barely sticks. Why?" | Design mystery | 15 (2 2 2 2 1 2 2 2) | A: "Loudspeaker or wireless charger, which should we slice open next? 👇" |
| Sat 12-26 | 7 PM | Complex machines | Magic | Automatic-car torque converter | "Why doesn't an automatic car stall when you stop in gear?" | Design mystery | 13 (1 2 2 2 2 2 1 1) | B |
| Sun 12-27 | 9 AM | Simple inventions | Hidden | Car engine thermostat (wax pellet) | "Your car engine's temperature is set by a lump of wax that melts at about 90 °C." | Scale / number | 15 (1 2 2 2 2 2 2 2) | A: "Spark plug or turbocharger, which should we slice open next? 👇" |
| Sun 12-27 | 2 PM | Mechanism | Hidden | Push-to-open cabinet latch (heart cam) | "You push this cabinet door every day. A tiny heart-shaped track decides: open or shut." | 1,000 times | 14 (1 2 2 2 2 2 2 1) | B |
| Sun 12-27 | 7 PM | **Best storytelling** | Secrets | Fire sprinkler head (glass bulb) | "In a real fire, sprinklers don't all go off at once. Only the ones the fire heats." | Myth flip | 16 (2 2 2 2 2 2 2 2) | A: "Fire extinguisher or emergency exit sign, which should we slice open next? 👇" |

**Why Sunday 7 PM is the fire sprinkler:** the only 16/16; a real myth every viewer has seen in films; built-in
tension (the fire grows while a liquid in a glass bulb slowly expands) and a single snap that resolves it.

## Gate fields and Discovery Engine chains

Beats: **0–3** Curiosity (glimpse of the money shot) · **3–10** Mystery · **10–18** Discovery · **18–27** Discovery,
deeper (move the part, see the consequence) · **27–35** Surprise → Satisfaction (full reveal, aha) · **35–40** outro,
always: "Follow Pocket Engineer for more machines, sliced open."

### Mon 12-21 9 AM — Gas stove flame-safety valve · Everyday · 15/16
*Why here:* everyone with a modern gas hob holds that knob daily and assumes it just "helps it light".
- **Assumption:** holding the knob down gives the gas a head start or helps the igniter.
- **Reality:** you are holding a safety valve open by hand until the flame heats a thermocouple; it makes a tiny
  voltage that powers an electromagnet, which then holds the valve open by itself.
- **Gap:** the flame powers its own safety switch; blow it out and the gas shuts itself off.
- **Visual proof:** flame on the thermocouple tip, current flowing to the magnet, then flame out → spring snaps the valve shut.
- **Accuracy:** standard thermoelectric flame-failure device; only on stoves that have one (say so). Don't explain the
  igniter (piezo film 12-14). Verify the millivolt order and the few-second hold before quoting.
- **Chain:** 0–3 inside the burner, a thin rod in blue flame + flash of a valve snapping shut → 3–10 "Let go too soon
  and it goes out. Why?" → 10–18 knob pushes a plunger, opens the valve against a spring, gas → flame →
  18–27 flame heats the tip, current flows, magnet grips; let go now and it stays open; let go early, no current, snap →
  27–35 wind blows the flame out, tip cools, current fades, valve slams shut. Aha: the flame is holding its own gas on.

### Mon 12-21 2 PM — Office chair gas lift · Hidden · 15/16
*Why here:* a design choice nobody notices in an object you sit on for hours; "I'm sitting on gas?!" is very shareable.
- **Assumption:** a big metal spring inside the column.
- **Reality:** a sealed cylinder of pressurised nitrogen; the lever presses a pin that opens a valve between two chambers
  around the piston; close it and the gas can't move, so the seat locks.
- **Gap:** no spring; the "lock" is just a closed door for the gas.
- **Visual proof:** blue gas flowing through the valve as the seat rises or sinks, then frozen when the valve shuts.
- **Accuracy:** standard gas-lift cylinder; leave out pressure numbers unless sourced.
- **Chain:** 0–3 inside the column, gas swirling, rod rising → 3–10 "Pull the lever, it rises. Sit, it sinks. Let go,
  it freezes. What's holding it?" → 10–18 lever → pin → valve opens → gas pushes the rod up →
  18–27 sit down: your weight squeezes gas through to the other chamber; release the lever, valve shuts →
  27–35 gas trapped on both sides, seat rock-solid. Aha: you're perched on compressed gas.

### Mon 12-21 7 PM — Aerosol spray can · Hidden · 15/16
*Why here:* surprising science with a felt clue (the can gets cold) that the reveal explains.
- **Assumption:** the can is pumped full of compressed air that slowly runs out.
- **Reality:** in most deodorant / air-freshener cans the propellant is a liquid; its vapour presses down on it; each
  spray lowers the pressure a little and more liquid boils to restore it, so pressure stays nearly constant.
- **Gap:** the can re-pressurises itself by boiling, and boiling takes heat; that's why it gets cold.
- **Visual proof:** liquid layer, dip tube flow, bubbles forming as you spray, can frosting.
- **Accuracy:** liquefied-gas propellant cans; bag-on-valve and compressed-gas cans differ, name the type. No flammability claims.
- **Chain:** 0–3 inside the can, liquid boiling + mist jet → 3–10 "Spray for ten seconds and the can goes cold. Why?" →
  10–18 press, valve opens, vapour pressure pushes liquid up the dip tube, it flashes into mist →
  18–27 vapour space grows, pressure dips, liquid boils to refill it, heat pulled from the can →
  27–35 spray after spray, same pressure, until the liquid is gone. Aha: a can of liquid that keeps re-pressurising itself.

### Tue 12-22 9 AM — Optical mouse · Knows · 15/16
*Why here:* used today by almost everyone at a desk; nobody suspects a camera.
- **Assumption:** the red light tracks movement like a laser pointer, or the mouse "feels" motion.
- **Reality:** a tiny camera photographs the desk surface thousands of times a second; a chip compares each frame with
  the last to see how far the texture moved.
- **Gap:** your desk's microscopic texture is the map.
- **Visual proof:** grazing LED light raising desk fibres, frames stacking, texture sliding, arrow → cursor.
- **Accuracy:** LED optical sensors; verify the frames-per-second figure from a sensor datasheet before using "thousands".
  Sequel noted: why it fails on glass.
- **Chain:** 0–3 under the lens, red glow + flicker of desk-texture frames → 3–10 "Why does it work on wood, cloth,
  paper — but not on glass?" → 10–18 LED at a low angle lights the bumps, lens, tiny sensor →
  18–27 move the mouse, next photo, bumps shifted, chip measures the shift, cursor moves →
  27–35 thousands of photos a second; on glass there's nothing to track. Aha: your mouse is a camera watching your desk.

### Tue 12-22 2 PM — Bike reflector · Secrets · 15/16
*Why here:* a design secret in plain sight; the "send it back" trick is a good share.
- **Assumption:** it's just shiny plastic, like a mirror.
- **Reality:** the back is hundreds of tiny three-sided corners; light bounces off three faces and leaves parallel to how
  it came in, so it goes straight back toward the headlight (and the driver's eyes).
- **Gap:** a mirror throws light away at an angle; this returns it to the source.
- **Visual proof:** one corner cube enlarged, beam bouncing three times; flat mirror comparison; tilt it and it still returns.
- **Accuracy:** standard corner-cube retroreflector (total internal reflection); works within a limited angle — say "from most angles".
- **Chain:** 0–3 inside the reflector, a grid of tiny pyramids, a beam bouncing → 3–10 "A mirror throws light away.
  So why does this shine right back at the car?" → 10–18 slice: corner cubes, beam hits face one →
  18–27 faces two and three; tilt the reflector, the beam still comes home → 27–35 headlight → reflector → driver's eyes;
  the cyclist lights up. Aha: a mirror that always aims back at you.

### Tue 12-22 7 PM — Train wheels are cones · Secrets · 15/16
*Why here:* a multi-step mystery with a beautiful answer; a natural follow-on for viewers of the car differential (12-17).
- **Assumption:** the flanges hold the train in a curve by scraping along the rail.
- **Reality:** the treads are tapered; in a curve the wheelset shifts outward, the outer wheel rolls on a bigger
  diameter and the inner on a smaller one, so a rigid axle steers itself. Flanges are a backup.
- **Gap:** no differential and no steering; the wheel's shape does it.
- **Visual proof:** contact point sliding across the cone, the two rolling circles glowing orange; cylinder wheels grinding.
- **Accuracy:** well documented (wheel conicity); conventional solid-axle wheelsets.
- **Chain:** 0–3 contact patch sliding on a sloped tread → 3–10 "Both wheels on one axle, but the outer rail is longer.
  Why doesn't it scrape?" → 10–18 slice the wheel: the tread is a cone →
  18–27 in the curve the set slides out, outer wheel on its big part, inner on its small part; swap in cylinders, they skid →
  27–35 the train glides through, then re-centres on the straight. Aha: the shape is the steering.

### Wed 12-23 9 AM — Digital bathroom scale · Knows · 15/16
- **Assumption:** a spring compresses inside, or a pressure pad.
- **Reality:** the feet are load cells: metal beams that bend a tiny amount; a zigzag foil strain gauge stretches with
  them, its resistance changes, a chip turns that into kilograms.
- **Gap:** your weight is read from a bend you can't see.
- **Visual proof:** exaggerated beam bend (labelled "exaggerated"), foil zigzag stretching, signal changing.
- **Accuracy:** standard load-cell scale (usually four cells); give no bend figure unless sourced.
- **Chain:** 0–3 a metal beam flexing, zigzag glowing → 3–10 "No spring, no needle. So how does it know?" →
  10–18 four corners, each a metal beam; step on, they bend → 18–27 the foil stretches longer and thinner, resistance
  rises; step off, it springs back → 27–35 four signals add into one number. Aha: it weighs you by how much metal bends.

### Wed 12-23 2 PM — Laptop heat pipe · Magic · 15/16
- **Assumption:** the fan blows on the chip; the copper bar just conducts heat.
- **Reality:** the copper pipe is hollow, holds a little water at low pressure; it boils at the chip, vapour races to the
  fins by the fan, condenses, and a wick inside pulls the water back.
- **Gap:** a sealed loop of boiling and "rain" with no pump.
- **Visual proof:** blue vapour one way, liquid creeping back along the wick, hot chip in orange.
- **Accuracy:** standard copper/water laptop heat pipes; describe the boiling point qualitatively ("well below 100 °C").
- **Chain:** 0–3 vapour rushing through a copper tube → 3–10 "The fan is over here. The heat is over there. How does it
  cross?" → 10–18 slice the pipe: nearly empty, a few drops of water; low pressure so it boils on the chip →
  18–27 vapour rushes to the cold fins, condenses, fan carries the heat out → 27–35 the wick pulls the water back;
  the loop never stops. Aha: a tiny weather system inside your laptop.

### Wed 12-23 7 PM — Self-balancing hoverboard · Magic · 15/16
- **Assumption:** you push it along, or it reads foot pressure as a joystick.
- **Reality:** each half has a tilt sensor (gyro + accelerometer) and a hub motor; the controller drives the wheel to
  keep the platform level, so leaning forward makes it drive under you.
- **Gap:** it's constantly catching a fall; moving is a side effect of balancing.
- **Visual proof:** tilt sensor flashing, centre-of-mass marker drifting ahead, wheel racing under it.
- **Accuracy:** standard two-wheel self-balancing board; foot pads only sense that a rider is on.
- **Chain:** 0–3 hub motor and sensor chip inside the deck → 3–10 "No handle, no buttons. How does it know?" →
  10–18 each half: tilt sensor + motor → 18–27 lean forward, sensor feels tilt, wheel drives under you, level again;
  one foot forward, one back → it turns → 27–35 hundreds of corrections a second. Aha: it's always about to fall, and
  catching you is the ride.

### Thu 12-24 9 AM — Traffic-light inductive loop · Knows · 15/16
- **Assumption:** a timer, a camera, or a plate that weighs the car.
- **Reality:** a wire loop in the saw cuts carries alternating current; the car's steel changes the loop's magnetic
  field, a detector senses it and calls for green.
- **Gap:** the road senses your car's metal, not its weight (which is why small bikes can be missed).
- **Visual proof:** road cross-section, loop and field lines, car disturbs them, signal to the controller, light changes.
- **Accuracy:** loops are standard where you see the cut lines; many junctions use cameras or radar instead — say so.
- **Chain:** 0–3 inside the asphalt, glowing loop, light flips → 3–10 "You stop at a red, it changes for you. What saw
  you?" → 10–18 wire loop, current, magnetic field above → 18–27 car rolls on, its metal bends the field, detector
  notices; car leaves, field returns → 27–35 controller gets the call, green. Aha: the road feels your car's metal.

### Thu 12-24 2 PM — Roller-coaster anti-rollback · Magic · 15/16
- **Assumption:** the clacking is the chain or motor working.
- **Reality:** a hinged "dog" under the train drags over a saw-tooth rack and drops past each tooth (the clack); if the
  train slid back, it would jam into the next tooth.
- **Gap:** the noise you hear is the safety system working.
- **Visual proof:** under-car cutaway, dog bouncing tooth to tooth; chain slack → roll back an inch → locked.
- **Accuracy:** classic chain-lift coasters; some newer ones use silent magnetic anti-rollbacks. No incident claims.
- **Chain:** 0–3 a metal tooth snapping under a car → 3–10 "What is that clack-clack on the way up?" →
  10–18 the chain pulls the train by a hook → 18–27 a second hook rides a saw-tooth rack and drops into every gap; stop
  the chain, the train slips an inch, locks → 27–35 the whole train climbs, every car caught at every tooth. Aha:
  each clack is a spot it can't roll back from.

### Thu 12-24 7 PM — Phone camera autofocus · Hidden · 14/16
- **Assumption:** focusing happens in software.
- **Reality:** the lens hangs on tiny springs inside a coil between magnets; current pushes it forward or back, like a
  speaker cone; the chip measures sharpness and adjusts.
- **Gap:** a physical lens moves inside your phone every time you tap to focus.
- **Visual proof:** lens barrel sliding, coil glowing, image going blurry → sharp.
- **Accuracy:** voice-coil motors in most phone camera modules (phase detection still moves the lens this way).
- **Chain:** 0–3 lens sliding inside the camera bump → 3–10 "Tap to focus. What moves?" → 10–18 slice the module:
  coil, magnets, springs → 18–27 current → coil pushed → lens moves, image sharpens or blurs → 27–35 sensor checks,
  current adjusts, lock. Aha: a tiny speaker motor moves your lens.

### Fri 12-25 9 AM — Pop-up toaster · Everyday · 15/16
- **Assumption:** the lever catches on a spring latch and a wind-up timer releases it.
- **Reality:** in most modern pop-up toasters, the lever closes a switch and an electromagnet grips a plate on the
  carriage; an electronic timer (the browning dial) cuts the magnet's power and the spring throws the bread up.
- **Gap:** the lever only stays down while power flows — unplug it and it pops.
- **Visual proof:** magnet glowing orange holding the plate; current cut → spring pop.
- **Accuracy:** electromagnet-hold design (most modern toasters); older ones used a bimetal strip — say "most modern".
- **Chain:** 0–3 a plate stuck to a glowing magnet, toast flying → 3–10 "Why does the lever stay down — and why does it
  pop if you pull the plug?" → 10–18 lever down, switch closes, heaters and magnet on, magnet holds →
  18–27 the dial sets a timer; turn it up, it waits longer → 27–35 timer cuts the magnet, spring throws the toast.
  Aha: a magnet, not a hook, holds your breakfast.

### Fri 12-25 2 PM — Pulse oximeter · Knows · 14/16
- **Assumption:** it squeezes or presses to feel your pulse.
- **Reality:** it shines red and infrared light through the finger; oxygen-rich and oxygen-poor blood absorb them
  differently; the part of the signal that pulses with each heartbeat isolates arterial blood; the ratio gives SpO₂.
- **Gap:** it reads the colour of your blood through your skin.
- **Visual proof:** two beams through the finger, arteries swelling with each beat, one beam dimming more than the other.
- **Accuracy:** standard transmission pulse oximetry. No health advice; don't quote accuracy figures.
- **Chain:** 0–3 red light passing through a finger, a pulse flickering → 3–10 "It's not squeezing. So how does it know?"
  → 10–18 red LED + infrared LED on one side, sensor on the other → 18–27 each heartbeat adds blood, light dips; the dip
  is your pulse → 27–35 compare red vs infrared dips → oxygen number. Aha: it reads your blood's colour.

### Fri 12-25 7 PM — Thermal inkjet printer · Magic · 15/16
- **Assumption:** ink is squirted by a pump or sprayed.
- **Reality:** each nozzle has a tiny heater; a pulse boils a thin film of ink in microseconds, the bubble shoves one
  drop out, collapses and draws in new ink — thousands of times a second.
- **Gap:** boiling used as a gun.
- **Visual proof:** one nozzle, heater flash, bubble, drop flying, refill; then a whole row firing a letter.
- **Accuracy:** thermal inkjet (as in HP and Canon); Epson uses piezo — name the design shown. Verify any timing figure.
- **Chain:** 0–3 a bubble bursting a drop out of a nozzle → 3–10 "No pump. So what fires the ink?" →
  10–18 one nozzle, a heater under the ink → 18–27 pulse, the ink boils, bubble shoves a drop; bubble collapses, ink
  refills → 27–35 a row of nozzles firing a letter on the page. Aha: every dot is a tiny boil.

### Sat 12-26 9 AM — Sensor faucet pilot valve · Everyday · 14/16
- **Assumption:** the battery drives a motor or a strong magnet that opens the water.
- **Reality:** a tiny solenoid only opens a pinhole; water drains from above a rubber diaphragm, supply pressure lifts it
  and the tap runs; close the pinhole and water refills above it through a bleed hole, pressing it shut.
- **Gap:** the water's own pressure opens and closes the valve; the battery just moves a pin.
- **Visual proof:** pressure colour above/below the diaphragm, pin lifting, diaphragm rising, flow.
- **Accuracy:** pilot-operated diaphragm valve (standard in sensor taps and washing-machine inlets). IR sensing gets one line.
- **Chain:** 0–3 a rubber diaphragm lifting, water bursting through → 3–10 "A battery this small can't hold back
  your water pressure. So what does?" → 10–18 sensor sees a hand, tiny plunger lifts off a pinhole →
  18–27 water above the diaphragm drains, pressure below lifts it, flow; pin drops, water refills above, it seals →
  27–35 the whole valve in motion. Aha: the water holds itself shut.

### Sat 12-26 2 PM — Flexible fridge magnet · Secrets · 15/16
*Why here:* "Experiments" slot — a test anyone can do at the fridge (flip it, rub two together).
- **Assumption:** a magnet with north on one face and south on the other; it should stick either way.
- **Reality:** flexible magnets are magnetised in thin alternating stripes, a pattern that puts most of the field on one
  face; the back barely grips. Rub two face-to-face and you feel the stripes as clicks.
- **Gap:** the field is engineered to one side.
- **Visual proof:** stripes of N/S, field loops curving out of the front only; flipped magnet slipping; two magnets clicking.
- **Accuracy:** flexible multipole (Halbach-like) magnetisation, documented.
- **Chain:** 0–3 field lines looping out of one face of a magnet → 3–10 "Flip it over and it barely sticks. Why?" →
  10–18 slice: thin stripes, north-south-north → 18–27 the loops stay short and bunch on one side; the back gets almost
  nothing → 27–35 rub two together: they click stripe by stripe. Aha: a magnet built to stick on one side.

### Sat 12-26 7 PM — Automatic-car torque converter · Magic · 13/16
- **Assumption:** the computer works a hidden clutch, like a manual.
- **Reality:** the engine spins a fan of blades (impeller) that throws oil at a second fan (turbine) on the gearbox; at
  idle the oil slips so the car can sit still in gear; a stator redirects oil to multiply pull from a stop; at cruise a
  lock-up clutch joins them.
- **Gap:** at a stop, only spinning oil links the engine to the wheels.
- **Visual proof:** oil swirling from impeller to turbine, slipping at idle, gripping as revs rise, stator turning the flow.
- **Accuracy:** conventional torque-converter automatics (not dual-clutch, not most EVs); mention the lock-up clutch.
- **Chain:** 0–3 oil swirling between two fans → 3–10 "Stopped in gear, engine running. Why doesn't it stall?" →
  10–18 engine fan throws oil at the gearbox fan → 18–27 at idle the oil slips; press the gas, oil hits harder, turbine
  turns; stator sends oil back for extra push → 27–35 at cruise, lock-up clutch joins them. Aha: an oil fan connects
  your engine to your wheels.

### Sun 12-27 9 AM — Car engine thermostat · Hidden · 15/16
*Why here:* "Simple inventions" — a lump of wax runs a modern engine's temperature.
- **Assumption:** a computer and sensor control engine temperature.
- **Reality:** a sealed pellet of wax melts and expands at a set temperature, pushing a pin that opens the valve to the
  radiator; as it cools it shrinks and a spring closes the valve.
- **Gap:** a lump of wax is the thermostat.
- **Visual proof:** wax melting orange, pin pushing, valve opening, coolant rushing to the radiator.
- **Accuracy:** wax-pellet thermostat (standard; some modern cars add an electric heater to it). Verify "about 90 °C"
  (typical opening temperatures ~80–95 °C) before using the number.
- **Chain:** 0–3 a pin sliding out of a melting pellet → 3–10 "Cold engine, coolant stays in. Hot engine, it rushes to
  the radiator. Who decides?" → 10–18 slice the thermostat: wax, pin, spring, valve → 18–27 engine warms, wax melts and
  swells, valve opens; cools, spring closes → 27–35 engine held at the right temperature. Aha: a lump of wax runs it.

### Sun 12-27 2 PM — Push-to-open cabinet latch · Hidden · 14/16
- **Assumption:** a magnet or a spring pops the door.
- **Reality:** a spring-loaded plunger has a pin that runs in a heart-shaped track: push once, the pin drops into the
  heart's notch and holds; push again, it leaves the notch, runs down the other side, and the spring pushes the door out.
- **Gap:** one small track turns the same push into "lock" or "release".
- **Visual proof:** pin tracing the heart, notch catch, release.
- **Accuracy:** heart-cam touch latch (common); magnetic push latches differ — name the type.
- **Chain:** 0–3 a pin tracing a heart shape → 3–10 "Same push. Once it locks, once it opens. How does it know?" →
  10–18 plunger, spring, pin in a track → 18–27 push 1: pin climbs, drops into the notch, held; push 2: pin hops out
  the other side → 27–35 spring throws the door open; the pin loops back. Aha: a heart-shaped track remembers.

### Sun 12-27 7 PM — Fire sprinkler head · Secrets · 16/16 (best storytelling)
- **Assumption (real myth):** smoke or an alarm sets off every sprinkler in the building at once, like in films.
- **Reality:** each head is its own heat sensor: a glass bulb of liquid expands as it heats until the bulb shatters,
  releasing a plug; water already in the pipe sprays onto a deflector. Only heads heated by the fire open.
- **Gap:** no central switch and no smoke sensing; the head is the sensor.
- **Visual proof:** hot gas layer under the ceiling, the bubble in the bulb shrinking, snap, spray from one head only.
- **Accuracy:** standard wet-pipe systems; deluge systems (special hazards) differ. Verify the bulb colour/temperature
  table (red ≈ 68 °C) before using it. No casualty statistics unless sourced.
- **Chain:** 0–3 a glass bulb with a shrinking bubble, then a glimpse of it bursting → 3–10 "In films, every sprinkler
  goes off. Why doesn't that happen?" → 10–18 slice the head: water already waiting behind a plug, held by a glass bulb
  → 18–27 fire heats the ceiling, liquid in the bulb expands, bubble shrinks… snap; the head next door stays dry →
  27–35 water hits the deflector and rains only on the fire. Aha: every head is its own fire detector.

## Candidates that failed (not produced)
| Candidate | Failed on |
|---|---|
| Air conditioner (backlog) | Same refrigeration cycle as the fridge (12-01) → WOW 1 |
| Tire grooves (backlog) | Visible from outside, widely known → WOW 1 |
| Touchless soap dispenser (backlog) | Same IR-reflection reveal as the motion light → WOW 1 |
| Room thermostat (backlog) | Bimetal / digital designs vary → Accuracy 1 |
| Car turn-signal click | Often a speaker sound in modern cars, varies → Accuracy 1 |
| Dimmer switch | Only a waveform to show → Visual 1 |
| Barcode scanner | Laser vs camera varies → Accuracy 1 |
| Wireless phone charger | Induction already shown (induction cooktop 12-07) → WOW 1 |
| Fridge ice maker · microwave magnetron | Fridge / microwave already in the sheet → sequel rule, needs your OK |

## Backups (passed the gate)
Automatic sliding door (radar + IR safety beam) 14 · Windshield rain sensor (total internal reflection) 14 ·
Parking sensors (ultrasonic echo) 13 · Laser printer (static drum) 14 — also an option in the Fri 7 PM prompt.
