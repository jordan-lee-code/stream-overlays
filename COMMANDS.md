# Chat commands

Every overlay command is written the same way:

```
!overlay action [what] [value]
```

- Each overlay has a word of its own that no other overlay uses.
- An action word always comes next. The word on its own does nothing.
- What it acts on, then how much, follow: `!goals set subs 30`.
- `show` asks to see an overlay. Where an overlay lets viewers draw the eye to it, `show` is the one thing they may type.
- What viewers type to take part stays short: `!enter`, `!join`, and votes such as `A` or `2`.

Square brackets mark what can be left off. A moderator can still enter somebody else with `!enter @name`. In Stream Machine the bar's numbers are the app's, so they are put right with `!totals`, not `!bar set`. Chat bot commands such as `!lurk`, `!points` and `!so` are not overlay commands and are unchanged.

| Overlay | Commands |
| --- | --- |
| Alert Box | `!alert skip`, `replay`, `pause`, `resume`, `clear`, `test [kind]` |
| Be Right Back | `!brb show`, `start [time]`, `start at 20:30`, `start meeting [time]`, `start custom <words>`, `add [meeting] <time>`, `subtract <time>`, `stop` |
| Bit Alerts (Stream Machine) | `!bits skip`, `hold`, `release` |
| Text to speech (Stream Machine) | `!tts voice femme`, `masc`, `neutral`, `default` |
| Scene moves (Stream Machine) | `!move <name> [seconds]`, `back`, `cam <spot>` (`top-left`, `top`, `top-right`, `left`, `middle`, `right`, `bottom-left`, `bottom`, `bottom-right`), `swipe up [scene]` (or `down`, `left`, `right`). Names are the moves you add for each scene |
| Viewer Queue (Stream Machine) | `!lobby join`, `leave`, `open`, `close`, `next [n]`, `remove <name>`, `clear` |
| Camera | `!camera show`, `hide`, `cover <words>`, `cover brb [time]`, `cover away [time]` |
| Chat Feed | `!chatfeed show`, `clear`, `hide <name>`, `show <name>` |
| Chat Poll | `!poll start [60s] A, B, C`, `end`, `add <seconds>`, `restart`, `cancel`, `undo`, `show results`, `hide` |
| Counter | `!count show`, `add [n]`, `subtract [n]`, `set <n>`, `undo`, `reset`, `lock`, `unlock` |
| End Credits | `!credits start`, `test`, `stop`, `reset` |
| Giveaway Wheel | `!giveaway spin [n]`, `open`, `close`, `lock`, `unlock`, `add <names>`, `remove <name>`, `ban <name>`, `unban <name>`, `clear`, `wipe`, `reroll`, `show winner`, `show entries`, `show who`, `show follows`, `set who <who>`, `set follows <date or off>` |
| Hype Meter | `!hype show`, `add <n>`, `set level <n>`, `reset`, `pause`, `resume` |
| Leaderboard | `!leaderboard show [bits, gifts or tips]`, `add <board> <name> <n>`, `remove <name>`, `reset [board]`, `resume` |
| Now Playing | `!nowplaying show`, `hide`, `refresh` |
| Rage Bar | `!rage show`, `hide`, `add [n]`, `subtract [n]`, `set <n>`, `set level <n>`, `fill`, `nope`, `lock [minutes]`, `unlock`, `reset`, `test subs [n]`, `test bits [n]` |
| Recent Activity | `!activity show`, `clear`, `reset` |
| Reminder | `!reminder show`, `add <time> [words]`, `snooze [time]`, `remove <number or words>`, `clear`, `clear all` |
| Rotating Panel | `!panel show [page]`, `hide`, `next`, `back`, `pause`, `resume` |
| Spin Wheel | `!wheel spin [n]`, `open`, `close`, `add <names>`, `remove <name>`, `clear`, `reroll`, `skip`, `delete`, `ask <question>`, `show winner`, `set mode <mode>`, `add forfeit <words>`, `remove forfeit <words>`, `clear forfeits`, `reset lives` |
| Squat Tracker | `!squats show`, `add <n>`, `subtract <n>`, `set <n>`, `reset`, `lock`, `unlock` |
| Start Countdown | `!countdown show`, `start [time]`, `start at 20:30`, `add <time>`, `subtract <time>`, `end`, `stop` |
| Stream Goals | `!goals show`, `set <what> <n>`, `add <what> <n>`, `subtract <what> <n>`, `reset`, `pause`, `resume`, `show snapshot`, `hide snapshot` |
| Sub Goals | `!subgoals show incentives`, `add incentive <subs> <words>`, `remove incentive <number or words>`, `clear incentives`, `add subs <n>`, `subtract subs <n>`, `set subs <n>`, `add bits <n>`, `add tips <amount>`, `reset subs`, `start subs`, `stop subs` |
| Subathon | `!subathon show`, `add <time>`, `subtract <time>`, `set <time>`, `pause`, `resume`, `lock`, `unlock`, `release`, `reset`, `reset cap`, `set day <n>`, `set powerup <times> [time] [events]`, `set powerup off`, `sleep`, `wake`; and for incentives `add incentive`, `remove incentive`, `clear incentives`, `show incentives`, `add subs <n>`, `subtract subs <n>`, `set subs <n>`, `add bits <n>`, `add tips <amount>`, `reset subs`, `start subs`, `stop subs` |
| Task List | `!task show`, `add <words>`, `done <number or words>`, `undo <number or words>`, `edit <number> <words>`, `remove <number or words>`, `clear`, `clear all` |
| Tier 3 Spotlight | `!tier3 next`, `add <name>`, `remove <name>`, `clear` |
| Two Truths and a Lie | `!lie next`, `skip`, `back`, `reset`, `reload`, `start [60s] [A, B, C]`, `reveal <letter>`, `end`, `add <seconds>`, `restart`, `cancel`, `undo`, `show results`, `show scores`, `clear scores`, `hide` |
| Transitions | `!transition show [kind] [seconds]`, `close [kind]`, `open` |
| Unified Bar | `!bar show [card]`, `hide`, `next`, `add <card> <part>`, `remove <card> [part]`, `clear <part>`, `set <what> <n>`, `reset` |
| This stream (Stream Machine) | `!totals set bits <n>`, `set subs <n>`, `set bitsgoal <n>`, `set subsgoal <n>`, `reset` |

## Moving from the old commands

The old forms no longer work. The changes you are most likely to reach for:

| Before | Now |
| --- | --- |
| `!count +1`, `!count =50` | `!count add 1`, `!count set 50` |
| `!squats 5` | `!squats add 5` |
| `!brb 5m`, `!brb back` | `!brb start 5m`, `!brb stop` |
| `!countdown 10m`, `!countdown live` | `!countdown start 10m`, `!countdown end` |
| `!reminder 15m tea` | `!reminder add 15m tea` |
| `!vote Pizza, Tacos` (Chat Poll) | `!poll start Pizza, Tacos` |
| `!lie`, `!lienext`, `!lieprev`, `!liereset`, `!lierefresh` | `!lie next`, `!lie skip`, `!lie back`, `!lie reset`, `!lie reload` |
| `!vote reveal B` (Two Truths) | `!lie reveal B` |
| `!spin` (Giveaway Wheel) | `!giveaway spin` |
| `!spin` (Spin Wheel) | `!wheel spin` |
| `!bar +5` (Rage Bar) | `!rage add 5` |
| `!bar add 2 clock` | `!bar add clock 2` |
| `!incentive add 15 words` | `!subgoals add incentive 15 words`, or `!subathon add incentive 15 words` |
| `!panel go 3`, `!panel prev` | `!panel show 3`, `!panel back` |
| `!totals bits 2000` | `!totals set bits 2000` |
