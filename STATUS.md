# Status

2027-01-02. Campaign round, on branch `patrol`. Nothing pushed or deployed: the public version is still `2b74db0`.

## Open it

`npm install`, `npm run build`, `npm run preview`, then the address it prints. Press **The long patrol** on the title page.

## What was weakest in the live version, and what changed

1. **You could not read a sound by eye.** The listening strip was thin, with words on top of it. Now it is taller, runs downwards in time, and shows each propeller's own beat: slow and wide for a tanker, quick and narrow for a warship, and a limp for the Kestrel. Names and directions stand clear of it, and tapping it picks a ship.
2. **Cold Water, the second mission, was long and empty.** 12 to 20 minutes for the scripted captains. The channel is now half as long and takes them 6 to 12.
3. **The pictures were flat.** The control room was one dark red with black shapes in it, and outside was one dark boat over bare ground. See "The look".

## What is new

- **The long patrol.** Six stops from harbour to home on a paper chart. At each you choose between two or three places: traders, a convoy, a tanker, a submarine, a life raft, narrows, or a supply boat. Hull, torpedoes, decoys and tiredness carry over. You can lie still for a day to sleep or mend, and then the Kestrel gains a day. Saved at every stop.
- **Captain Ravn of the Kestrel** follows you. Ravn notices which way you turn when attacked, whether you dive or rise, whether you hide under the cold line, and whether you drop decoys, and acts on it. The chart page says what Ravn has learned and what to do instead. Habits fade when you change. Ravn learns only from what enemy crews could tell, and a test checks that.
- **The water.** A level or sloping cold line, rain that comes and goes, storms, a band where sound carries far, and ice that grinds. Each shows on the depth column and colours the sea outside.
- **Four crew members**: Ines listens, Tomas loads, Odalys mends, Wim steers. Each has a face, a skill with three steps, and a story told in a line or two at each stop. They can be hurt, never lost. Their lines are written, not spoken: there is no voice recording.
- **The look.** Each person in the control room has a light of their own: amber at the dials, green at the sound screen, warm light from the next room. When you are hunted the white lamps go out. Outside there are light shafts, kelp, jellyfish, a whale that stays away from fights, a glow in the water where the boat moves, lightning in storms, and the cold line as a shimmer you pass through.
- Full screen button on the title and pause screens. You can no longer shoot at a life raft.

## Tested

- **Patrols by script**, 12 on each level. Easy: both captains got home every time. Standard: 12 careful, 11 careless. Hard, where one lost boat ends it: 3 careful, 0 careless.
- **Every single mission** can be won on every level. The beginner-like captain wins all 12 runs on Easy, except the last mission (8 of 12). The careful one wins 12 on Easy, except The Duel (9).
- **Skipping ahead** whenever allowed, scripts still win on Easy: 12 of 12 in most missions, 9 and 10 of 12 in The Duel. A mission then takes about 2 to 7 minutes. Three-minute skips were tried and made The Duel harder (29 wins in 40 against 35), so it is two.
- **Rules tests**: old saves load, nothing leads to a dead end, Ravn learns only what crews could tell.
- **In Chrome**: a patrol from harbour to home at 1440x900, 390x844, 844x390, 360x640 and 667x375; all seven waters in all three views; the raft; every mission; touch at phone, sideways and tablet sizes. Pictures looked at on desktop, phone and sideways.
- **An AI newcomer**, no sound, screen only: won the first mission and two stops on Easy, and got the people off the raft at a third. It could follow the sounds by eye. It did not know how to find the raft, steer to it or that it had to come up. Those are fixed, but no new tester has seen the fix.

## Not tested

- No person has played it. No real phone, Safari or Firefox.
- The new sounds (the Kestrel's limp, rain coming and going) were not listened to.
- Speed on a quiet PC. Next to the live version on the same crowded PC it drew about as many pictures a second (20 to 30 against 11 to 31).
- The page crashed in the test browser twice, both times with the PC at 100%. It did not happen again in a full repeat, in six reloads in a row, or in 14 missions in a row with memory staying level. Cause not known.

## Weak spots

1. **Quiet stretches.** The newcomer "wouldn't play three more stops at this pace". Since then Skip ahead passes two minutes at a time instead of one, and runs faster. Nobody has tried that yet, and some stops still hold long waits.
2. **The Kestrel felt like another warship** to the newcomer at first meeting. Its learning only shows later in the patrol.
3. **Hard** is very hard over six stops: 3 in 12 for the careful captain.

## For Zach

Does the patrol make you want to know what happens at the next stop?
