# Play: interaction notes

Read with `Docs/DESIGN_SYSTEM.md`. Content is invented sample data. `shared.css` holds exact values; build with tokens and shared components, not by copying the CSS.

| File | State |
|---|---|
| `index.html` | A room, with session notes beside it |
| `lookup.html`, `narrow-960.html` | A person looked up, at 1440 and 960 px |
| `ask.html` | A question and its answer |
| `long-room.html`, `empty-room.html`, `all-rooms.html` | Long text, nothing written, the room list |
| `fight-setup.html`, `fight.html` | Starting a fight, and running it |
| `end-of-session.html` | The wrap-up |
| `offline.html` | Connection lost |

## Always true

- Session notes never close, move or lose the cursor. A lookup, question or fight changes the other side only.
- Esc closes a lookup and returns the cursor to the same place in the notes.
- Nothing asks the DM to decide something mid-session.
- The page never scrolls at 1280 x 720 or larger. Panels scroll inside it.

## The find box

- Ctrl+K or Cmd+K focuses it from anywhere. Arrow keys move, Enter opens, Esc clears it and returns to the notes.
- Order: exact and starts-with name matches, then partial matches, then "Ask: ...". Typing a question or an instruction puts "Ask" first.
- Rooms match by number ("14") or name. An unknown name offers "Add ... to World".
- A known name opens with no AI call.

## Lookup panel

- 1400 px and up: sits between the room and the notes. Narrower: covers the room, and its close button says "Back to room 1".
- Opening a link inside a lookup adds "Back".
- "Add a note" is private unless "Safe to share with players" is ticked. During a session it also adds "Ash ghast: afraid of the bell" to the session notes under the current room. One undo removes both, unless that line was edited since.

## Rooms

- "Read aloud" is the largest text on the page. It is what the DM performs from.
- Ways out say what kind they are (doorway, stairs, locked, hidden, one-way) in words and an icon. Rooms already visited say so.
- Moving to a room starts a new heading in the notes. An empty heading is dropped.

## Party strip

Name, HP, AC and passive perception, plus "bloodied" at half HP or less and "down" at 0, in words as well as color. Under 1400 px perception is dropped; under 1200 px AC is too.

## Fight

- Monsters are rolled already; the DM types the players' rolls. A blank goes last.
- Type a number in a row, then Enter for damage or Shift+Enter to heal. The minus and plus buttons do the same.
- "Next turn" skips monsters that are down. The active monster's actions show below the list.
- One undo reverses the last HP change.
- "End fight" adds one line to the session notes, such as "Ghast ambush: 3 rounds, 2 of 2 monsters down."

## Asking

- The answer streams in, with Stop while it does. Sources are a quiet line under it.
- A request is the approval: it saves at once and shows a receipt with Undo.
- A failed question stays in place with "Try again", and is answered in place.

## End of session

One button saves everything. Names that weren't recognized are listed with "Add" and never block saving. If saving fails, say so, keep the notes and offer "Try again".

## Connection lost

Typing keeps working and is kept in the browser. The status says "Not saved yet" and it saves by itself when the connection returns.
