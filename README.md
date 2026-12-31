# Submarine Hunt

A 3D submarine game that runs in the browser. You command one boat in dark water and mostly cannot see. Listen, work out where the ships are, take one good shot, and get away before they work out where you are.

**Play: https://zach-shirley.github.io/submarine-hunt/**

![The control room and the chart](docs/room.jpg)

![A warship seen through the periscope](docs/periscope.jpg)

![The replay map after a mission](docs/replay.jpg)

Status: playable and complete. Eight missions, three levels and a random patrol.

## How to play

Listening is safe but only tells you a direction. As you move, the directions cross, and the cloud on the chart shrinks onto the ship. The Fire button shows the chance of a hit. A ping shows everything nearby at once and tells every warship where you are.

Speed makes noise. The amber ring on the chart is how far away you can be heard. Cold water, the seabed, hills and wrecks all help to hide you.

|                                                                       | Mouse or touch         | Keyboard |
| --------------------------------------------------------------------- | ---------------------- | -------- |
| Steer                                                                 | Tap the chart          | A D      |
| Speed                                                                 | Stop, Slow, Half, Full | W S      |
| Depth                                                                 | Tap the depth column   | R F      |
| Ping                                                                  | Ping                   | Space    |
| Fire                                                                  | Fire                   | Enter    |
| Decoy                                                                 | Decoy                  | Q        |
| Next target                                                           | Tap a ship             | Tab      |
| Room, outside, periscope                                              | Tabs on the picture    | 1 2 3    |
| Skip ahead, up to a minute                                            | Skip ahead             | X        |
| Faster time (it also speeds up by itself in quiet water), pause, mute | Buttons at the top     | T, P, M  |

A new player's Start button goes straight into the first mission, which teaches turning, listening and one shot, in that order. The first torpedo usually leaves within about half a minute. On a phone, words have their own line under the picture, one message at a time. **Skip ahead** lets up to a minute at sea pass in a few seconds. It stops at once, and says why, when a new ship is heard, a warship closes in, a shot gets good or starts to slip away, your torpedo is about to arrive, or you reach the place you tapped. It is refused while charges or torpedoes are near you. When charges are sinking near you, the chart closes in and circles them. Every sound is also drawn, so the game can be played muted.

## Fair enemies

The enemy crews never read your position. Each one has only what it could hear, see or find with a ping, and works with the same kind of cloud of guesses that you do. When they lose you they search outward from the last place they knew about, and they can be wrong. On Hard they hear better and two missions have an extra warship, but nobody is ever told where you are. Two fixes in a row do give them your course and speed, so turn after you ping.

A ping costs more than your position. Two warships that both hear it compare directions and place you better. The nearest one attacks, the others wait where you will be if you hold your course, and the ships you are hunting turn and run. Every third ping they hear brings another warship: one at most on Easy, three on Standard and four on Hard. That ship knows only what the others know.

The first public version let a captain who pinged all the time win most missions. The table below shows how that stands now.

After each mission a replay map shows what you knew, what they knew and how far your noise carried, with a list of the moments that gave you away. The replay stops for a moment at each of them and says what happened.

## How hard it is

Wins out of 12 runs by scripted captains. The careful one listens and shoots only when sure. The careless one hurries and shoots early. The other two sail like the careful one, but one pings at most twice near a target and one pings all the time. Each cell reads Easy / Standard / Hard.

| Mission         | Careful      | Careless     | Two pings    | Always pinging |
| --------------- | ------------ | ------------ | ------------ | -------------- |
| First Shot      | 12 / 12 / 12 | 12 / 12 / 12 | 12 / 12 / 12 | 12 / 12 / 12   |
| Cold Water      | 12 / 10 / 7  | 12 / 5 / 2   | 12 / 10 / 7  | 12 / 6 / 0     |
| The Convoy      | 12 / 12 / 10 | 12 / 12 / 11 | 12 / 12 / 9  | 0 / 0 / 0      |
| The Minefield   | 12 / 9 / 7   | 12 / 9 / 5   | 12 / 9 / 7   | 12 / 0 / 0     |
| Two Life Rafts  | 12 / 10 / 10 | 12 / 6 / 2   | 12 / 10 / 10 | 0 / 0 / 0      |
| Under the Ice   | 12 / 12 / 9  | 12 / 11 / 10 | 12 / 12 / 11 | 12 / 5 / 0     |
| The Duel        | 9 / 9 / 10   | 12 / 8 / 5   | 12 / 12 / 11 | 12 / 4 / 4     |
| The Iron Regent | 12 / 10 / 7  | 8 / 9 / 5    | 11 / 11 / 8  | 0 / 0 / 0      |

A captain who does nothing never won in any run. These are scripts, not people, so they show how the missions compare rather than how hard you will find them.

## Run it

Needs Node 24.

```
npm install
npm run dev
```

`npm test` checks the rules without drawing anything. `npm run missions` has scripted captains play every mission. `npm run build && npm run test:browser` plays the built game in Chrome.

## What was tested

- The rules: the same orders always give the same mission, enemies search where they last knew you were, every mission can be won on every level, damaged saves still load, constant pinging loses, and doing nothing never wins.
- The chance shown for a hit in the first mission: over 60 scripted runs on each level, a first shot fired as soon as it showed 75% hit 49 or 50 times. The guide tells you to wait for 75%. Across all missions the figure is a little hopeful near the top: shots shown as 80 to 90% hit 76% of the time.
- In Chrome: a script clicks through the first mission by following the guide, from the first tap to the replay map, every mission drawn, and touch at phone, sideways phone and tablet sizes. It also checks that words never cover the picture on a phone, that names on the chart do not overlap, and that a near depth charge shakes the boat and a far one does not.
- Speed on built-in laptop graphics, measured on an earlier version: about 60 frames a second or better in all three views at 1440 x 900. At 1920 x 1080 it gave 20 to 33, measured while other programs were using most of the same graphics chip, so the true figure is not known yet. The game lowers its sharpness by itself when it runs slowly.
- An AI tester who had never seen the game played two missions using only the screen. It found view buttons that ignored the mouse, a time button that kept switching itself off, and several unclear words. A second one won missions 1 and 2 on Easy from the guide alone. It found that closing Settings resumed the game instead of returning to the pause menu, menus that were cut off on a sideways phone, a periscope button that raised the boat without warning, and too much waiting. The faults were fixed and the waiting cut, though sneaking past warships is still slow. A third one played missions 1 to 3 on a phone-sized screen and a desktop. It won mission 1 from the guide alone, and found damage that went unexplained in mission 2, a long wait with no progress shown while a torpedo ran, and a key that covered your boat in the replay. Those were fixed; it did not play the fixed version.

Not tested: real phones, Safari and Firefox. No person outside the project has played it yet, so the difficulty comes from scripted captains.

## Known limits

- One boat, one kind of torpedo, and no saving in the middle of a mission.
- Sounds are made in code from filtered noise. There are no recordings and no spoken voices.
- The sea is simplified: one layer of cold water, and sound travels in straight lines.

## How it was made

The rules came first, with no pictures at all. Three scripted captains played every mission until a careful one could win anywhere and a careless one could win the early missions on Easy. The pictures, controls and sound were added on top of those same rules.

The scripts found real problems. The minefield was mostly luck, so it now has fewer mines and hitting one does less harm. The rescue was nearly impossible until the rafts became easier to hear.

The ships, crews and seas are invented. None of them stands for a real country or war.

## Credits

Made by Zach Shirley with Claude (Anthropic) doing the design, code and testing work. All models, pictures and sounds are generated by code in this repository; there are no outside art or audio files. Drawing uses [three.js](https://threejs.org) (MIT). The fonts are Spectral and Sofia Sans Condensed (SIL Open Font License). Notices are in [third-party.txt](public/third-party.txt).

All rights reserved; source is public to read.
