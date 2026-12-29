# QuestLog design system, v2

**Status:** Draft, 2026-12-29. Written against `develop` at `91d7837`.
**Destination:** replaces `Docs/DESIGN_SYSTEM.md` (first ticket in `Docs/milestones/MILESTONES_WEB.md`).
**Pictures:** `Docs/mockups/website-play/`, `website-world/`, `website-prep/`, `website-setup/`.

`Docs/DESIGN_SYSTEM.md` describes the first prototype. An agent following it would build the wrong thing.

| Today's document says | Now |
|---|---|
| Hover card is the signature interaction | A lookup panel that opens by click, tap or key. Nothing works by hover alone |
| NPC blue is also the button color | Entity colors are only for entities. Controls are ice white |
| Letter tiles for entities | Type icons |
| Emoji and Unicode icons | Lucide icons |
| 56 px rail, plus a 300 px panel or 360 px dock | Top bar with Play, Prep and World; panels per place |
| `--text-muted` and `--text-dim` for small text | `--text-muted` is raised to a readable value; `--text-dim` is for disabled controls only |
| Campaign themes | Not in v2: all four fail text contrast. Remove the `.theme-*` blocks; keep the stored value |
| Phone and tablet layouts | v3 |

Kept: the four dark background planes, Crimson Pro and DM Sans, spacing and radius tokens, CSS custom properties only, and shared components first.

## 1. Principles

1. **Live play comes first.** Judge every screen by "could a DM use this with players waiting?"
2. **Notes never move.** Nothing covers, closes or steals focus from session notes.
3. **A request is the approval.** Save at once, show a receipt, offer undo.
4. **Color means a type of thing.** Never decoration, never a button.
5. **Show only what is real.** No section, button or number without something behind it.

## 2. Color

```css
/* packages/shared/src/styles/design-tokens.css */
--text-secondary: #a9c0ce;
--text-muted: #7f99a9;
--accent: #d0e4f0;            /* controls, focus, active navigation */
--accent-hover: #eef6fb;
--accent-muted: rgba(208, 228, 240, 0.1);
--state-active-soft: rgba(208, 228, 240, 0.06);
--border-control: #54758a;    /* new: outlines of inputs and buttons */
--border-divider: #2b4358;    /* new: lines inside a panel */
--bg-selected: #24405a;       /* new: selected row, highlighted option */
--alert-bg: #2b1c20;          /* new */
--alert-text: #f0c9c4;        /* new */
--alert-icon: #ef9a8c;        /* new */

/* apps/web/src/index.css */
--ent-npc: #6895e8;       --ent-npc-rgb: 104, 149, 232;
--ent-pc: #eef6fb;        --ent-pc-rgb: 238, 246, 251;      /* new */
--ent-monster: #e37860;   --ent-monster-rgb: 227, 120, 96;  /* new */
--ent-faction: #82efab;   --ent-faction-rgb: 130, 239, 171;
--ent-location: #edb949;  --ent-location-rgb: 237, 185, 73;
--ent-item: #15c1b9;      --ent-item-rgb: 21, 193, 185;
--ent-arc: #ccaeff;       --ent-arc-rgb: 204, 174, 255;
--ent-rule: #a9c0ce;      --ent-rule-rgb: 169, 192, 206;    /* new */
```

Recalculate the existing `-bg`, `-border` and `-glow` values from the new `-rgb` values at the same opacity, so old components keep working until they are replaced. `--accent` stops being an alias of `--ent-npc`.

| Type | Icon (Lucide) | | Type | Icon (Lucide) |
|---|---|---|---|---|
| NPC | `user` | | Location | `map-pin` |
| Player character | `shield-user` | | Item | `gem` |
| Monster | `skull` | | Story arc | `route` |
| Faction | `flag` | | Rule | `scroll-text` |

Sessions use `book-open` and sources use `file-text`, both in `--text-secondary`.

- **Color never works alone.** An entity has its icon or an underline. A rule's link has a dashed underline. HP says "bloodied" or "down". Warnings have an icon and words.
- **Location gold is close to a warning amber.** So warnings use the alert colors, never gold.
- **The private lock is neutral**, not colored.
- **On `--bg-selected`, use `--text-primary` or `--text-secondary` for text.** Entity colors are for the icon there; NPC and monster are 3.6:1.

The new entity colors stay apart for full-color vision (15.7 at the closest pair, up from 6.7) and in simulated red-green (9.8, up from 1.6) and blue (8.8, up from 4.0) color blindness. Text and entity colors reach at least 4.5:1 and control outlines 3:1 on all four background planes.

`design-tokens.css` is shared with the observability dashboard, so its accent and small text change too. Check its screens in the same ticket.

## 3. Type

| Size | Use |
|---|---|
| 12 | Room labels above notes, small counts. Nothing smaller |
| 14 | Labels, buttons, secondary lines |
| 16 | Anything read at a glance: notes, prose, names in lists, inputs |
| 20 | Panel headings, key numbers such as AC |
| 28 | The name of the room, person or page |

- **Crimson Pro 600** for names and titles. **Crimson Pro 400 at 23 px** for read-aloud text only; it is the one exception to the scale.
- **DM Sans** for everything else. **JetBrains Mono** only for numbers that line up.
- Sentence case everywhere. No uppercase labels.
- Names wrap. They are never cut off.

## 4. Layout

| Width | Play | Prep | World |
|---|---|---|---|
| 1400 and up | Room, lookup and notes | Brief and chat | Types, list and page |
| 1200 to 1399 | Room or lookup or fight, then notes | Brief and chat | Types, list and page |
| 900 to 1199 | Same, tighter | Brief and chat, tighter | Types, then list or page |
| Under 900 | Stacks. Not designed for | Stacks | Stacks |

- One top bar: campaign menu, Play, Prep, World, the find box, and one action.
- Text columns are at most 680 px wide.
- Everything fits 1280 x 720 without the page scrolling. Panels scroll inside. Nothing scrolls sideways at 900 px and up.
- Controls are at least 32 px high, 40 px in Play.
- Container queries and focus styles can't be inline, so each feature gets one small stylesheet for those only.

## 5. Components

Use these before making anything.

| Component | Job | State |
|---|---|---|
| Button, IconButton | Actions. One filled button per panel at most | Exists; restyle to neutral |
| Input, Select, Textarea, FormField | Fields, with a visible label | Exists |
| Modal | Only for something that can't be done in place | Exists |
| StateMessage, Alert | Empty, loading and error states | Exists |
| TypeIcon | An entity's icon in its color | New; replaces EntityAvatar |
| EntityLink | A name in prose. Opens a lookup or page | New; replaces the hover card |
| EntityTag | A name as a button, in "Here" and "Likely to appear" | New |
| AppBar, CampaignMenu | The top bar and campaign switching | New; replaces Rail |
| FindBox | Find, ask or add, from anywhere | New |
| LookupPanel | One thing, laid out by type, over the current screen | New |
| EntityBody | The type layouts, shared by LookupPanel and World pages | New |
| Receipt | What changed, with Undo | New |
| ListRow | Icon, name, one line | New |
| SessionNotes | Notes by room, always open in Play | New |
| PartyStrip | Names, HP, AC, passive perception, money | New |
| TurnList | Initiative, HP and damage entry | New |
| AskThread | Questions and answers, used in Play and Prep | New |
| ChangeCard | Proposed changes with checkboxes | New |
| CompareCard | Two claims side by side | New |

Chip stays for plain tags only. It must stop coloring sources as if they were entities.

### Layout by type

Every type starts with icon, name and one line, then "Safe to share", "Only you" and "Connected to". Each type adds:

| Type | Adds |
|---|---|
| Monster | First: AC, HP, speed, abilities, traits, actions |
| Player character | First: HP, AC, passive perception, what they carry |
| Item | First: who has it |
| Place | Last: its rooms, grouped by level |
| Room | Its own order: read aloud, only you, here, ways out |
| Rule | First: its tiers or steps |
| NPC, faction, story arc | Nothing. An NPC with stats gets a "Combat stats" button |

## 6. Behavior

- **Saving:** at once. Receipt in place, with Undo. The receipt stays until the next change to that thing.
- **Asking first:** only when the agent had the idea, or many things change together. One card for all of it.
- **Deleting:** archive instead, with Undo. No "are you sure?" dialogs, except for something that truly can't be undone.
- **Unfinished edits** are kept when the DM leaves, and offered back.
- **Errors** appear where the problem is, say what happened and what is safe, and offer the next step.
- **Empty** says so in one line and offers the one thing to do next.
- **Loading:** say what is happening. Answers stream. Long work carries on if the DM leaves.
- **Keyboard:** everything is reachable. Focus goes to what just opened and returns on close. Focus ring is 2 px `--text-primary`.
- **Motion:** 120 ms color changes only. With reduced motion, answers appear whole.

## 7. Words

| Say | Not |
|---|---|
| Safe to share | Description, public |
| Only you | DM notes, secret |
| Session notes | Notes, log |
| Place, room | Location entity |
| Ways out | Exits, connections |
| Fight | Encounter, combat |
| Add to World | Create entity |
| Your plan | Agenda, pins |

Say what happened, in the product's terms: "Private note added. Also in session notes". Never show a tool name, id or error code.

## 8. Adding a feature

1. **Which place?** Used while players wait: Play. Used to get ready: Prep. Something known about the campaign: World. If none fits, it's a setting.
2. **Which existing piece?** Work down the table in section 5.
3. **Still need a new pattern?** Write a strategy doc first. Don't invent one in a ticket.

Planned features, checked against this system:

| Feature | Where it goes | Built from | Needs new design? |
|---|---|---|---|
| Character sheets (v1.11 draft) | World page for the character; numbers in PartyStrip | EntityBody, ChangeCard to review what was read, Receipt | Small: comparing two sheets |
| Combat stats editing | World | FormField, Receipt | Small: a long form |
| Conditions, and adding a monster mid-fight | Play | TurnList, FindBox | Small |
| Player recaps (6.3) | Prep, after a session | AskThread, Textarea | Small: marking what players know |
| Secrets and reveals (6.2) | Everywhere | "Safe to share" and "Only you" already split them | Small: a "revealed on" line |
| Quick reference (7.3) | The find box | FindBox, LookupPanel | No |
| Global search (16) | The find box | FindBox | No |
| Contradictions, corrections | Prep, and a wrong answer in chat | CompareCard, Receipt | No |
| Data export, cost warnings (18, 19) | Settings | Button, Alert | No |
| Rules compendium (draft) | One entry in World, and the find box | FindBox, LookupPanel, ListRow, Receipt | **Yes**, for browsing and entry pages. Looking up a rule needs nothing new |
| Maps (Milestone 20 draft) | World, a place's page, then Play | LookupPanel for a dot's detail; the map itself is new | **Yes** |
| Relationship map (5.3) | World | Nothing yet | **Yes** |
| Mascot (8.2) | Undecided | Not in the redesign | **Yes**, or drop it |
| Phone and tablet (v3) | All | Nothing works by hover, and panels are separate | **Yes** |

## 9. Checks for every screen

These can all run in the existing Playwright setup.

- No axe violations at 1440 and 960 px.
- Every text item reaches 4.5:1, and control outlines and icons 3:1.
- Every control is reached by Tab and has a visible focus ring.
- Nothing is cut off at 900, 960, 1280, 1440 and 1920 px, with "The Collapsed Observatory of the Ember Magister" as a name.
- No page scroll at 1280 x 720.
- Empty, loading and error states each have a test.
- In Play: opening and closing a lookup leaves the notes' text and cursor unchanged.
