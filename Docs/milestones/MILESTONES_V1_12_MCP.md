# QuestLog — v1.12 Milestones (Rules Lookup & Compendium)

**Location:** `Docs/milestones/MILESTONES_V1_12_MCP.md`
**Status:** Planned by Alex and sent for ticketing on 2026-12-29. No tickets filed yet. v1.11 is kept for character sheets.
**Checked against:** `develop` at `91d7837`

This file covers slices 1 to 3. Slice 4, the wiki on the website (tasks .14 to .19), goes with the website milestones once those are in the repo, and isn't ready to ticket.

## Milestone M-COMPENDIUM: Rules lookup and living wiki

**Goal:** ask "how does grapple work?" in chat and get the actual rule, including your table's version of it. Upload other rule sets and add homebrew. Browse, search and edit the same library on the website.

### What it is

One library of rules, spells, feats, conditions, monsters, items, classes, species and backgrounds. Every entry belongs to a rule set, and each campaign chooses which rule sets it uses. There are three kinds:

- **Built in:** the free 2014 D&D rules, loaded from the start.
- **Uploaded:** a book, a third-party set, the 2024 rules, or another game.
- **Homebrew:** what you write yourself. Always there.

What goes where:

- The wiki says what a thing is. Goblin, Grappling, +1 longsword.
- The campaign says which one. Snarl the goblin, the sword Kael carries, the heat in Ash Keep.

Adding a wiki monster or item to a campaign makes a copy, as item templates already do. Later wiki edits don't change it.

### Done when

The website parts of 5 and 6 arrive with slice 4.

1. "How does grapple work?" returns the full Grappling entry and names its source. It also brings the Grappled condition.
2. A question without the rule's name works: "can I drag someone I'm holding?"
3. With a house rule for grappling, that answer comes first, marked as homebrew, with the original rule one step away.
4. When the library has nothing, the answer says so. It never passes off the model's own memory as the rule.
5. A homebrew spell, item or monster made in chat can be found straight away, in chat and on the website.
6. On the website, a known name opens in under a second with no AI call.
7. An uploaded rule set can be looked up in chat, answers name it, and it can be switched off for a campaign or removed completely.
8. Loading the library changes nothing about lore answers or the names detected in session notes.

### Decisions

Alex answered 2 and 3 directly on 2026-12-29, and sent the plan for ticketing with 1 as recommended.

**1. Rules live in a library of their own, not as campaign entities.** QuestLog scans session notes for entity names. A simple whole-word check of a made-up five-sentence recap matched 12 entries from the 2014 spells, monsters, items, equipment, feats and conditions, among them Light, Silence, Sleep, Knock, Gate and Guard. QuestLog's own matching is looser. Every lore question would also carry a list of about 1,270 extra names.

Uploading a rulebook as an ordinary campaign source has a similar problem: rules text competes with campaign lore in every answer. So a rule set is never stored as a campaign source.

The `rule` entity type stays for mechanics tied to a place or story, like Caldera Heat. House rules, which `create_entity` also sends there today, go in the library instead. Lookup searches both.

**2. The 2014 rules load first.** They come from the SRD 5.1, the free subset Wizards publishes under a license that allows bundling it with credit (CC-BY-4.0). It has 319 spells, 334 monsters and the full combat rules, but only one feat. Uploads fill gaps like that.

**3. Rule sets can be uploaded.** Uploads come straight after lookup, ahead of homebrew. Small sets and text files come first. Whole PDF books need a decision first (M-COMPENDIUM.8). Uploaded sets stay in the private database and never go in the public repo.

The website layout is still open. It blocks slice 4 only.

### Tasks

Each slice is useful alone. Sizes use the ticket tiers.

#### Slice 1: look it up in chat

- [ ] **M-COMPENDIUM.1 — Library table** (M). Rule sets, and their entries: name, other names, kind, text, the fields each kind needs, and links to related entries.
- [ ] **M-COMPENDIUM.2 — Load the 2014 rules, conditions and spells** (M). Long chapters are split by heading, so an answer is one rule and not a chapter. Can be rerun safely.
- [ ] **M-COMPENDIUM.3 — Load the 2014 monsters, items, classes and the rest** (M).
- [ ] **M-COMPENDIUM.4 — Search** (M). Exact and other names first, then similar names, then meaning. "Grapple" must find both Grappling and Grappled.
- [ ] **M-COMPENDIUM.5 — `look_up` tool** (M). One new MCP tool covering the campaign's rule sets and its own `rule` entities. Every answer names its rule set. Web chat uses the same tool later.

#### Slice 2: upload rule sets

- [ ] **M-COMPENDIUM.6 — Manage rule sets** (M). Create, rename and remove a set. Choose which ones a campaign uses, and which wins when two define the same thing. Homebrew always wins. Existing and new campaigns start with the built-in 2014 rules on.
- [ ] **M-COMPENDIUM.7 — Upload a rule set in chat** (M). Attach a file, and Claude reads it and sends the entries in parts, so the server needs no PDF reading and no AI calls beyond indexing the text for search. A preview shows what is new, what clashes and what couldn't be read. Nothing is searchable until confirmed, and one confirm saves the whole set. Best for text files and shorter documents. Any game system works as text; stat fields follow D&D 5e.
- [ ] **M-COMPENDIUM.8 — Upload a whole PDF book** (L, needs a strategy doc). To decide: how to read two-column pages and tables, and what a full book costs in AI calls. Where the original file is kept is decided: object storage ([G-773](https://github.com/AWM-Development/QuestLog/issues/773), resolved 2026-12-29). Until that ships, a deploy deletes the original.

#### Slice 3: homebrew

- [ ] **M-COMPENDIUM.9 — Create and archive homebrew in chat** (M). Rules, spells, feats, items, monsters and the rest.
- [ ] **M-COMPENDIUM.10 — Edit homebrew, with earlier versions kept** (S, waits on [G-057](https://github.com/AWM-Development/QuestLog/issues/667)). G-057 decides version history. Use its answer, so there is one history and not two.
- [ ] **M-COMPENDIUM.11 — House rules** (S). A homebrew entry can replace one from another set, for one campaign or all of them. The original text is never edited, so reloading a set can't erase your changes.
- [ ] **M-COMPENDIUM.12 — Copy a monster or item into a campaign** (M). Campaign monsters have no place for bonus actions, reactions or legendary actions. In the 2014 SRD, 32 of 334 monsters have legendary actions and 12 have reactions. Add those fields first, or copies lose abilities.
- [ ] **M-COMPENDIUM.13 — Item templates join the library** (M). They are the same idea. Existing tools keep working.

### Order

- Slice 1 first: .1, then .2, .3 and .4 in any order, then .5. .4 is tested on a small sample, so it doesn't wait for the full load.
- Slices 2 and 3 can then overlap. .7 needs .6. .10, .11 and .13 need .9. .12 needs only slice 1.
- One database change at a time. .1, .12 and possibly .6 and .11 add tables or columns, so only one of them can be in progress.
- v1.10 (production readiness) waits for all MCP milestones, so this one pushes it back unless Alex exempts it.

### Not in this milestone

Character builder, automatic rules enforcement, dice, encounter balancing ([G-049](https://github.com/AWM-Development/QuestLog/issues/661)), loot tables, and sharing rule sets or homebrew with other people.

### Data sources

Checked 2026-12-29. Pin the exact version of each when loading, and compare a sample with the official PDF.

- [5e-bits/5e-database](https://github.com/5e-bits/5e-database): structured 2014 data: spells, monsters, items, conditions, classes and 33 rules sections. Its 2024 data has no general rules text.
- [ttrpg_srd_markdown](https://github.com/nemo-illusionist/ttrpg_srd_markdown): the full SRD text for both editions. A second source to check against, and the source for 2024 rules if they are added.
- [SRD downloads and license](https://dndbeyond.com/srd): the credit line must appear in the repo and with official entries.
