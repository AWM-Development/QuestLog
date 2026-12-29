# QuestLog website v2: handoff for ticketing

**Status:** Draft, 2026-12-29. Nothing is filed. Written against `develop` at `91d7837`.
**Read with:** `Docs/DESIGN_SYSTEM_V2.md` (how it looks and behaves), `UX_STAGE1_FINDINGS.md` in the claude.ai Project (why), and [the prototype](https://claude.ai/artifact/ERWPo7Grna9RFzHw6rQSxL).
**Destination:** `Docs/milestones/MILESTONES_WEB.md`, eight milestones, five decisions (two in gates that are already open), 43 tickets.

**The plan in one line:** new shell and look, then look things up, then change them, then run a session, then fights, chat and prep. After each milestone the website does something useful it couldn't do before.

## Before any ticket runs

Only Alex can do these.

1. **Commit the package.** Unzip `questlog-website-v2.zip` at the repo root. It replaces no existing file. It adds:
   - four folders under `Docs/mockups/`, which agents may not write to: 31 pages, a picture of each, and notes on how each screen behaves
   - this plan, as `Docs/milestones/MILESTONES_WEB.md`
   - `Docs/DESIGN_SYSTEM_V2.md`, which ticket 1.1 moves into place
2. **Open website work.** Three files currently tell agents not to build this:
   - `Docs/milestones/MILESTONES_V2.md` says nothing in it may be picked. Add a line saying `MILESTONES_WEB.md` replaces the items in "What happens to the old V2 list" below.
   - `AGENTS.md` says SourcesPage is the only kept web surface.
   - `.claude/rules/frontend.md` says to leave chat and the session editor alone, and that `--accent` aliases the NPC color.
3. **Update one line of the mandate.** `Docs/AUTOPILOT_MANDATE.md` § 12 says anything that previews in MCP appears on the website as a card to approve. The decision on 2026-12-24 replaced that: a request saves at once with undo, and a card appears only for the agent's own ideas or many changes together.
4. **Answer the five decisions below.** W1 and W2 need none of them.

## Decisions

D3, D4 and D5 each become one strategy issue. D1 and D2 belong with gates that are already open. Every one has a recommendation, and the tickets assume it.

### D1. What undo does when something changed since

**Settled with [G-057](https://github.com/AWM-Development/QuestLog/issues/667)** on 2026-12-29: the website and chat share one history, and this rule applies to both.

**Question:** You edit Doran, then the agent edits Doran, then you press Undo on your first edit. What happens?

**Why now:** Undo replaced approval, so everything that changes data waits on this. Today there is no undo, and adding an item, correcting lore and logging a session have no reverse at all.

| Option | Good | Bad |
|---|---|---|
| **A. Undo only what is untouched** | Never destroys newer work. Simple to explain | Sometimes says no |
| B. Undo always restores the old text | Always works | Silently erases the newer edit |
| C. Merge the two | Loses nothing | Hard to build, and surprising when wrong |

**Recommendation: A.** If that field changed since, the receipt says "Changed since" and opens the page.

**If yes:** a change log with before and after for each website write, and one undo call that every feature uses.
**Hard to undo:** little. The log only adds data.

### D2. How rooms connect

**Question:** Where do ways out live: which rooms join, and whether the way is a door, stairs, locked, hidden or one-way?

**This is open gate [G-055](https://github.com/AWM-Development/QuestLog/issues/665). Don't file a new one.** Settle it there, with Play's needs added.

**Why now:** Play's "Ways out" has nothing behind it. Rooms already belong to a place, but not to each other.

| Option | Good | Bad |
|---|---|---|
| **A. The existing, unused relationships table, plus properties** | One mechanism for "Connected to" and "Ways out", in Claude and on the website | Needs fixed kinds for rooms, so icons and warnings can rely on them |
| B. A separate table for rooms | Simplest for rooms | Two mechanisms to build and keep in step |
| C. Text in the room's private notes | Nothing to build | Can't be clicked. One room can disagree with the other |

**Recommendation: A,** which is where G-055 already leans.

**If yes:** a connection between rooms has a fixed kind (doorway, up, down, locked, hidden, one-way drop), a note ("DC 16, star chart cabinet") and one-way or not. People and factions keep free-text labels. Levels need nothing new: a level is a place inside a place.
**Hard to undo:** moderate, once dungeons are entered.

### D3. Saving a fight in progress

**Question:** Does the website save turn order, round and monster HP, so a refresh doesn't lose the fight?

**Why now:** G-037 chose not to save fights, because Claude holds them in the conversation. A web page has no conversation to hold them.

| Option | Good | Bad |
|---|---|---|
| **A. Save it on the server, one fight at a time** | Survives a refresh or another device | New data, and it partly reopens G-037 |
| B. Keep it in the browser | Quick | Lost on another device. Claude can't see it |
| C. Don't save | Nothing to build | A refresh mid-fight loses everything |

**Recommendation: A, for the website only.** The MCP `encounter` tool stays as it is. Player HP comes from v1.11 (M-PCSHEET.4), not from the fight, so it carries to the next room.

**If yes:** one running fight per campaign, removed when it ends, leaving one line in the session notes.
**Hard to undo:** little.

### D4. Read-aloud text, and where session excerpts go

**Question:** Is a room's shareable description its read-aloud text? And should logging a session stop adding excerpts to shareable descriptions?

**Why now:** They are one problem. Logging a session today adds note excerpts to each mentioned entity's shareable description. If that field is what you read aloud, your private notes end up in it.

| Option | Good | Bad |
|---|---|---|
| **A. Use the description, and send excerpts to private notes, in Claude too** | No new field. Keeps the two apart everywhere | Changes what `confirm_log_session` writes |
| B. Add a read-aloud field | Fully separate | Another field to fill, and private notes still land in descriptions |
| C. Website only | Claude's behavior is untouched | The same session saves differently depending on where you end it |

**Recommendation: A.** The tool's inputs don't change, so nothing breaks for Claude. Excerpts already in descriptions stay where they are.

**Hard to undo:** little going forward. Sorting old excerpts would be separate work.

### D5. What website chat may change

**Question:** Which changes can chat make on the first version, and what stops a runaway cost?

**Why now:** Website chat only answers in text. Letting it act means it can take several steps for one message, and each step costs money.

| Option | Good | Bad |
|---|---|---|
| **A. A short list, with a step limit** | Covers what a DM asks for mid-session. Predictable cost | Lore corrections stay in Claude at first |
| B. Everything MCP can do | Complete | Includes changes that can't be undone yet |
| C. Text only | No work | "Fix that" doesn't work, which is the point of the design |

**Recommendation: A.** Start with looking up, adding notes, editing and creating entities, items and money, and building a fight. Stop after a fixed number of steps per message and say so. Chat calls the same tool code as MCP, never a copy.

**Hard to undo:** little. Tools can be added one at a time.

## Milestones

Tier is a proposal. "Needs" lists tickets and decisions. Every ticket also carries "Rules for every website ticket", below.

### W1. New shell and look

**Useful by itself:** the app opens in the current campaign, small text is readable, and Play, Prep and World exist. Until they are replaced, chat sits under Prep, and sessions and sources under World.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 1.1 | Replace `Docs/DESIGN_SYSTEM.md` and correct the frontend rule | D | | Both match `Docs/DESIGN_SYSTEM_V2.md`, including the `.cursor` mirror |
| 1.2 | New color tokens; remove the four `.theme-*` blocks and the theme picker | S | 1.1 | `contrast.test.ts` covers text, entity and outline colors on all four planes; a campaign saved with an old theme shows the base colors; the dashboard's screens are checked |
| 1.3 | TypeIcon, EntityLink, EntityTag | M | 1.2 | All eight types render; EntityAvatar and the hover card are gone |
| 1.4 | AppBar, CampaignMenu and new addresses | M | 1.3 | Old addresses redirect; `/` opens the last campaign; Rail is gone |
| 1.5 | Receipt, ListRow and the standard empty, loading and error states | S | 1.2 | Each has a component test and an axe check |

**Mockups:** `website-setup/index.html` for the menu.

### W2. Look anything up

**Useful by itself:** any person, place, monster, item or rule is two seconds away, from any screen.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 2.1 | Read calls on the web API: list, get by id, get by name, children | S | | Router tests pass; results match the `get_entity` and `list_entities` tools for the same data |
| 2.2 | FindBox | M | 1.4, 2.1 | "14", "obser" and "dora" find the right thing without an AI call; arrows, Enter and Esc work |
| 2.3 | EntityBody and LookupPanel | M | 1.3, 2.1 | Each of the eight types has its layout; Esc returns focus |
| 2.4 | World: types, list, filter and entity page | M | 2.3 | Works at 960 and 1440 px; an unknown filter shows the empty state |
| 2.5 | Place page with rooms by level, and the room page | M | 2.4 | A seeded 30-room place shows its levels; ways out are hidden until 4.4 |

**Reuse:** `entity.service.ts` has all of these reads. **Mockups:** `website-world/`.

### W3. Change things, with undo

**Useful by itself:** the DM can keep the campaign up to date without Claude.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 3.1 | Change log and undo service | M | D1 | Undo restores the exact earlier value; undo after a newer edit refuses and says so |
| 3.2 | Edit an entity, with drafts kept | M | 2.4, 3.1 | Known names link on save; leaving and returning keeps the draft; an empty name is refused |
| 3.3 | Add, archive and restore | S | 3.1 | Each shows a receipt; undo reverses it |
| 3.4 | Add from the find box | S | 2.2, 3.3 | An unknown name offers "Add"; Enter saves it |
| 3.5 | Add a note to an entity | S | 3.1 | Private unless ticked; undo removes it |
| 3.6 | Items and money: who has it, hand over, add, spend | M | 3.1 | Handing over shows on both pages; adding an item can be undone |

**Reuse:** `entity.service.ts` and `inventory.service.ts`. Removing an added item is new. **Mockups:** `website-world/editing.html`, `add.html`, `item.html`.

### W4. Run a session

**Useful by itself:** this is the first version worth taking to the table.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 4.1 | Session state: the open session, current room, rooms visited | S | | One open session per campaign; reload returns to the same room |
| 4.2 | SessionNotes: plain notes by room, autosave, kept offline | M | 4.1 | Typing with the network off loses nothing after a reload; two open tabs don't overwrite each other |
| 4.3 | Room view and all rooms | M | 2.5, 4.1, D4 | Matches `index.html`, `long-room.html` and `empty-room.html` |
| 4.4 | Ways out | M | 3.1, 4.3, D2 | Both rooms show a connection; a one-way one shows on one side only; add and remove work with undo |
| 4.5 | Play layout: room, lookup and notes together | M | 2.3, 4.2, 4.3 | The notes' text and cursor are unchanged by a lookup at all three widths |
| 4.6 | PartyStrip | S | 4.5, M-PCSHEET.4 | Four characters show HP, AC and passive perception, with "bloodied" and "down" |
| 4.7 | An entity note also goes in session notes | S | 3.5, 4.2 | One undo removes both; an edited line stays |
| 4.8 | One shared "log a session" service | M | D4 | `confirm_log_session` and the website call the same code; excerpts go to private notes; the MCP contract test is unchanged |
| 4.9 | End session | M | 4.7, 4.8 | One button; a line from 4.7 isn't copied to the entity twice; a failed save keeps everything |

**Watch out:** the logging steps live inside `packages/mcp/src/tools/confirm-log-session.ts` today, and the website's `finalize` only marks a session as finished. 4.8 moves them into `packages/core`. **Mockups:** `website-play/`.

### W5. Fights

**Useful by itself:** a whole fight without leaving the page.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 5.1 | A room on each saved encounter, and the web API for them | M | 2.1 | `save_encounter` takes an optional room, as an addition; a fight saved in Claude with a room is returned for that room |
| 5.2 | Save the running fight | M | D3 | Reload mid-fight keeps order, round and HP; ending removes it |
| 5.3 | Start and run a fight | M | 4.5, 5.1, 5.2, M-PCSHEET.4 | Starts from the room; matches `fight-setup.html` and `fight.html`; undo reverses the last HP change |
| 5.4 | Conditions, and adding a monster mid-fight | S | 5.3 | Conditions are free text; a new monster joins at its place in the order |

**Reuse:** `encounter.service.ts`, and the initiative and HP code behind the `encounter` tool.

### W6. Chat that can act

**Useful by itself:** 6.1 makes today's chat reachable from every screen, and needs no decision. The rest lets it do things.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 6.1 | AskThread: ask from any screen, with stop and try again | M | 2.2 | New answers are always in view; a failed question is answered in place; sources are neutral |
| 6.2 | Chat can use the approved tools | L | 3.1, D5 | "Doran lost a brother, not a sister" changes one field and returns a receipt; the step limit stops a loop |
| 6.3 | ChangeCard for the agent's own ideas | M | 6.1, 6.2 | Unticked changes aren't saved; reopening the chat shows the result, never a live button |

**Watch out:** `llm.service.ts` streams text only. 6.2 is the largest ticket here; split it if the plan doesn't fit one session. **Mockups:** `website-play/ask.html`, `website-prep/`.

### W7. Prep

**Useful by itself:** ten minutes of prep that carries into the session.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 7.1 | The brief beside chat: last time, open threads, likely people, unspent items | M | 2.3, 6.1 | Only sections with real data show; `prep_brief` still works |
| 7.2 | Plan and starting room | M | 4.1, 7.1 | A line added in Prep appears as a checklist in Play |
| 7.3 | Fights in the brief: list, add, edit and delete | M | 3.1, 5.1, 7.1 | Matches `edit-fight.html`; delete can be undone |
| 7.4 | Two things that disagree | M | 3.1, 7.1 | Keeping one, or both, is saved and can be undone |
| 7.5 | Chat builds a fight | S | 6.3, 7.3 | The card saves a fight to a room, or opens it for editing |

**Watch out:** the brief's "loose ends" and "suggested follow-ups" always come back empty, and threads are only session tags. 7.1 leaves out what is empty; better threads are later work.

### W8. The rest of World, and setup

**Useful by itself:** nothing is left on the old design.

| # | Ticket | Tier | Needs | Done when |
|---|---|---|---|---|
| 8.1 | Sessions: list, read and edit | S | 2.4, 3.1 | Matches `session.html` |
| 8.2 | Sources in the new design, with failure and duplicate states | M | 2.4 | Matches `source-failed.html`; upload still works |
| 8.3 | Review names found in a source | M | 3.3, 8.2 | Unticked names aren't added; one undo removes all of them |
| 8.4 | Connected to: add, show and remove relationships | M | 3.1, D2 | Shows on both ends |
| 8.5 | New campaign, empty campaign and settings | S | 1.4 | A new campaign reaches its first entity in under a minute |
| 8.6 | Remove the old pages and unused components | S | 6.1, 7.1, 8.1, 8.2 | The dead-code check passes with nothing added to its baseline |

### W9. Quick cards

**Goal:** the one fact you need about anyone, without opening anything. **Added 2026-12-29. No tickets until its gates are resolved.**

**Useful by itself:** rest on a name to see who it is, with the facts you chose. The card is an extra: every name stays a link that opens the full lookup.

| Order | Gate | Decides |
|---|---|---|
| 1 | [G-935](https://github.com/AWM-Development/QuestLog/issues/935) | What is on a card, and how pinning works |
| 2 | [G-936](https://github.com/AWM-Development/QuestLog/issues/936) | How the card behaves. Needs a mockup |

**Order:** the basic card can follow W2. Pins follow 3.1 and 3.2. Nothing in W10 is needed, except to pin a section.

### W10. Story prep

**Goal:** write an arc as parts you can shape, connect and reorder. **Added 2026-12-29. No tickets until its gates are resolved.**

**Useful by itself:** a whole arc written up and linked to its people, places and fights, with no session involved.

| Order | Gate | Decides |
|---|---|---|
| 1 | [G-937](https://github.com/AWM-Development/QuestLog/issues/937) | What an arc is made of |
| 2 | [G-938](https://github.com/AWM-Development/QuestLog/issues/938) | How far a page can be customized |
| 3 | [G-055](https://github.com/AWM-Development/QuestLog/issues/665), question (f) | How a connection reads from the other end |
| 4 | [G-939](https://github.com/AWM-Development/QuestLog/issues/939) | How a prepared part reaches the table. Best decided before 7.2 is built |
| 5 | [G-940](https://github.com/AWM-Development/QuestLog/issues/940) | The arc page. Needs a mockup |

**Order:** follows W3. Linking parts also needs 8.4, and fights need 5.1. The step into Play needs 4.5, 4.9 and 7.2, and comes last.

## Rules for every website ticket

- `Mockup:` names the exact file, and `Context files:` includes `Docs/DESIGN_SYSTEM.md` and that folder's `NOTES.md`.
- Compose from section 5 of the design system. A new pattern needs a strategy doc.
- The mockup's `shared.css` is for exact values. Don't copy it into the app.
- Exit conditions include the checks in section 9 of the design system.
- Routers stay thin: the same `packages/core` services as MCP, never a second version.
- MCP tools keep working, and the contract test changes only by additions.
- New columns and tables only add. Anything else waits for Alex.
- Mockup content is invented. Don't seed it into a real campaign.

## What happens to the old V2 list

| Old item | Now |
|---|---|
| 4.3 Post-save processing | W4 (4.8, 4.9) |
| 5.1 Entity pages | W2, W3 |
| 5.2 Relationships | W8 (8.4) |
| 5.4 Suggest unknown names | Partly W3 (3.4) and W4 (4.9). Automatic detection stays in V2 |
| 6.1 Prep brief | W7 |
| 7.2 Combat tracker | W5 |
| 7.3 Quick reference, 16 Global search | W2 (2.2). Searching inside session text stays in V2 |
| 8.1 Campaign themes | Out of v2 |
| 9.1 Tablet layout | v3 |
| 9.4 Rail redesign | Dropped. There is no rail |
| 12.1 Draft recovery | W4 (4.2) |
| 13.1 Confirmation dialogs | Replaced by undo (3.1) |
| 14 Shortcuts and empty states | Find box and empty states in W1 and W2. Other shortcuts stay |
| 5.3, 6.2, 6.3, 7.1, 8.2, 8.3, 9.2, 9.5, 9.6, 10, 11, 15, 17 to 19 | Unchanged, still in V2 |

## Order, size and overlaps

- **Order:** W1, W2, W3 and W4 in turn. Then W5 and W6 in either order, then W7. W8 fits in the gaps. W9 can start after W2, and W10 after W3, once their gates are resolved.
- **Shortest path to the table:** W1 to W4 is 25 tickets. Without connections and the party strip (4.4, 4.6) it is 23.
- **Pace:** a normal-mode shift takes at most 4 tickets, so all 43 would need at least 11 shifts. Holiday mode takes 8 per shift and ends on 2027-01-04.
- **v1.11 character sheets:** the party strip (4.6) and running a fight (5.3) need current HP from M-PCSHEET.4, which itself waits for T-202. Everything else in W1 to W4 can go ahead without them.
- **Two drafts claim v1.11:** character sheets and the rules compendium. One needs another number before either is filed.
- **Session logging links the wrong entities.** `MILESTONE_20_MAPS.md` measured this and proposes a bug ticket. Fix it before 4.8 and 4.9, because End session writes to whatever was linked.
- **Maps** (`MILESTONE_20_MAPS.md` in the claude.ai Project) replaces old item 7.1 and builds on W2 and W4. **The compendium** (`MILESTONE_COMPENDIUM.md`) adds an entry to World and results to the find box after W2. Both need their own mockups.
- **T-720** also edits Milestone 7 in `MILESTONES_V2.md`. Land one before the other.
- **Not checked:** the full list of open GitHub issues. Compare these tickets with it before filing.

## Not in this plan

Phone and tablet, campaign themes, maps, the relationship map, the mascot, merging duplicates, and copying from another campaign on the website. Editing combat stats by hand is the first thing to add afterwards; until then, use Claude.
