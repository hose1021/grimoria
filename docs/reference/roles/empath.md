# Empath

- Role id: `empath`
- Team: Townsfolk
- Scenario: Trouble Brewing
- Setup: none
- Reminder tokens: none
- Wakes: first and other nights
- First-night prompt: Give a finger signal.
- Other-night prompt: Give a finger signal.
- Pinned source: [Empath r1724](https://wiki.bloodontheclocktower.com/index.php?title=Empath&oldid=1724)
- Local snapshot: `docs/official/wiki/Empath.r1724.wikitext`

## Ability

> Each night, you learn how many of your 2 alive neighbors are evil.

## Clarifications

- The Empath keeps learning if their living neighbours are good or evil.
- The Empath only learns how many of their neighbours are evil, not which one is evil.
- The Empath does not detect dead players. So, if the Empath is sitting next to a dead player, they do not get info about that dead player. Instead, they get info about the closest alive player in that direction.
- The Empath acts after the Demon, so if the Demon kills one of the Empath's alive neighbours, the Empath does not learn about the now-dead player. The Empath's information is accurate at dawn, not at dusk.

## How to Run

Each night, wake the Empath. Show them fingers (0, 1, or 2) equaling the number of evil players neighbouring the Empath. Put the Empath to sleep.

## Examples

- The Empath neighbours two good players—a Soldier and a Monk . The Empath learns a '0'.

The next day, the Soldier is executed. That night, the Monk is killed by the Imp. The Empath now detects the players sitting next to the Soldier and the Monk, which are a Librarian and an evil Gunslinger. The Empath now learns a '1'.

There are only three players left alive: the Empath, the Imp, and the Baron. No matter who is seated where, the Empath learns a '2'.
