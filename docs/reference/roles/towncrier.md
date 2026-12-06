# Town Crier

- Role id: `towncrier`
- Team: Townsfolk
- Scenario: Sects & Violets
- Setup: none
- Reminder tokens: Minions Not Nominated, Minion Nominated
- Wakes: other nights only
- Other-night prompt: Either nod or shake your head.
- Pinned source: [Town Crier r3145](https://wiki.bloodontheclocktower.com/index.php?title=Town_Crier&oldid=3145)
- Local snapshot: `docs/official/wiki/Town_Crier.r3145.wikitext`

## Ability

> Each night*, you learn if a Minion nominated today.

## Clarifications

- The Town Crier knows when Minions nominate.
- Each night, the Town Crier learns either a “yes” or a “no”.
- They do not learn which players are Minions or how many Minions made nominations, just whether or not any Minions made nominations today.

## How to Run

Each dawn, mark the Town Crier with the **MINIONS NOT NOMINATED** reminder, and remove the **MINION NOMINATED** reminder, if any.

Each day, if any Minion makes a nomination, replace the **MINIONS NOT NOMINATED** reminder with the **MINION NOMINATED** reminder.

Each night except the first, wake the Town Crier. If the Town Crier is marked **MINIONS NOT NOMINATED**, shake your head no. If the Town Crier is marked **MINION NOMINATED**, nod your head yes. Then, put the Town Crier to sleep. Remove the **MINION NOMINATED** reminder, if any.

If you forget whether a Minion made a nomination or not, wake each Minion at night and ask by showing them the **DID YOU NOMINATE TODAY?** info token. They must answer honestly, then go to sleep.

## Examples

- Today, four players nominated. Two of them were Minions. Many players voted, but there was no execution. That night, the Town Crier learns a “yes.”
- A Minion called for the exile of a Traveller, who was exiled. That night, the Town Crier learns a “no.” (Exiles are never affected by character abilities.)
