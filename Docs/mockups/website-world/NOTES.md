# World: interaction notes

Read with `Docs/DESIGN_SYSTEM.md`. Content is invented sample data.

| File | State |
|---|---|
| `index.html` | Nothing selected |
| `person.html`, `monster.html`, `item.html`, `place.html`, `room.html` | One page per kind of thing |
| `editing.html` | Editing a person |
| `add.html` | Adding someone new |
| `session.html` | A past session |
| `source-review.html`, `source-failed.html` | Names found in a source, and a source that couldn't be read |
| `narrow-960.html` | A person at 960 px |

- **Navigation:** each type shows its own icon and color. Sessions and Sources sit apart, below.
- **List:** the filter matches name and one-line summary. No match offers "Add ...". Archived things are behind "1 archived" at the bottom.
- **Rooms** aren't in the Places list. They are on their place's page, grouped by level. The filter still finds them.
- **Under 1200 px** the page replaces the list, with "Back to list".
- **Following a link** opens that page and adds "Back".
- **Editing** happens in place, as plain text. Names link themselves on save. Save needs a name. Leaving keeps the unfinished edit, and the button then reads "Keep editing".
- **Every change** (edit, archive, restore, add, hand over) saves at once and shows a receipt with Undo at the top of the page. There are no confirmation dialogs.
- **Items** have "Who has it", which saves on change and shows on that person's page too.
- **A source** can be left while it is being read. When done it lists new names with a type for each; unticking skips one. A source with the same name is refused, with the reason.
- **A source that failed** says why and offers "Try again" and "Paste the text instead".
