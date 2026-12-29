# Prep: interaction notes

Read with `Docs/DESIGN_SYSTEM.md`. Content is invented sample data.

| File | State |
|---|---|
| `index.html` | The brief, with an empty chat |
| `chat-suggests.html` | Chat proposes private notes |
| `chat-fight.html` | Chat builds a fight |
| `edit-fight.html` | Editing a saved fight |

- **Start session** opens Play in the chosen room with the cursor in the notes. If a session is already open, this row is replaced by one line saying so.
- **Your plan** is a plain list. Any open thread can be added to it. In Play it appears above the session notes as a checklist, closed to one line with the number left.
- **Show only what is real.** Leave out a section that has nothing behind it.
- **Fights:** each has a name, a room and a count for each monster. Saving needs a name and at least one monster.
- **Two things disagree:** both claims side by side with where each came from. Keep one, or say both are true. The choice can be undone.
- **Chat:** Enter sends, Shift+Enter adds a line. The box grows to about six lines. New answers scroll into view. An empty chat offers three starting questions.
- **Chat asks first** only when the change was its own idea or touches many things. One card holds all of them, each with a checkbox. "No thanks" changes nothing.
- **Looking up a name** replaces the chat column until it is closed.
