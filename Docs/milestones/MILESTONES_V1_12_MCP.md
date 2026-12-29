# QuestLog — v1.12 Milestones (Rules Library)

**Open work:** [the v1.12 milestone on GitHub](https://github.com/AWM-Development/QuestLog/milestone/14). The items below without a checkbox are open there; this file keeps the reasoning (G-059).

**Location:** `Docs/milestones/MILESTONES_V1_12_MCP.md`
**Status:** CANONICAL task source for v1.12. Every task has a ticket except M-COMPENDIUM.8, which waits on a gate.
**Created:** 2026-12-29, from the plan Alex sent for ticketing. v1.11 is reserved for character sheets.

## Why v1.12 exists

Ask "how does grapple work?" in chat and get the actual rule, including your table's version of it. Today QuestLog knows the campaign but none of the rules.

It becomes one library of rules, spells, feats, conditions, monsters, items, classes, species and backgrounds. Every entry belongs to a rule set, and each campaign chooses which it uses:

- **Built in:** the free 2014 D&D rules, loaded from the start.
- **Uploaded:** a book, a third-party set, the 2024 rules, or another game.
- **Homebrew:** what you write yourself. Always there.

The library says what a thing is: Goblin, Grappling. The campaign says which one: Snarl the goblin, the sword Kael carries. Adding a library monster or item to a campaign makes a copy, as item templates already do.

**Open gates:**
- [G-851](https://github.com/AWM-Development/QuestLog/issues/851) — blocks M-COMPENDIUM.8, whole PDF books.

**Resolved gates going into this milestone:**
- [G-057](https://github.com/AWM-Development/QuestLog/issues/667) — resolved 2026-12-29. Homebrew edits go in the one shared change log, and undo never overwrites newer work.
- [G-850](https://github.com/AWM-Development/QuestLog/issues/850) — resolved 2026-12-29. Rules live in a library of their own, not as campaign entities or sources. The 2014 rules load first, from the SRD 5.1 under CC-BY-4.0. Rule sets can be uploaded, straight after lookup, and stay in the private database.

---

## Milestone M-COMPENDIUM — Rules lookup and living wiki

**Done when:**

1. "How does grapple work?" returns the full Grappling entry, names its source and brings the Grappled condition.
2. A question without the rule's name works: "can I drag someone I'm holding?"
3. A house rule for grappling comes first, marked as homebrew, with the original one step away.
4. When the library has nothing, the answer says so. It never passes off the model's own memory as the rule.
5. A homebrew spell, item or monster made in chat can be found straight away.
6. An uploaded rule set can be looked up in chat, answers name it, and it can be switched off for a campaign or removed.
7. Loading the library changes nothing about lore answers or the names detected in session notes.

### Tasks

**Slice 1: look it up in chat**

- **M-COMPENDIUM.1 — Library tables and service** ([T-852](https://github.com/AWM-Development/QuestLog/issues/852))
- **M-COMPENDIUM.2 — Load the 2014 rules, conditions and spells** ([T-853](https://github.com/AWM-Development/QuestLog/issues/853), Blocked on T-852)
- **M-COMPENDIUM.3 — Load the rest of the 2014 rules** ([T-854](https://github.com/AWM-Development/QuestLog/issues/854) monsters and items, [T-855](https://github.com/AWM-Development/QuestLog/issues/855) classes, species, backgrounds and feats, both Blocked on T-853)
- **M-COMPENDIUM.4 — Search** ([T-856](https://github.com/AWM-Development/QuestLog/issues/856), Blocked on T-852)
- **M-COMPENDIUM.5 — `look_up` tool** ([T-857](https://github.com/AWM-Development/QuestLog/issues/857), Blocked on T-853, T-854, T-855, T-856)

**Slice 2: upload rule sets**

- **M-COMPENDIUM.6 — Manage rule sets** ([T-858](https://github.com/AWM-Development/QuestLog/issues/858) choose them per campaign, Blocked on T-857; [T-859](https://github.com/AWM-Development/QuestLog/issues/859) create, rename and remove, Blocked on T-858)
- **M-COMPENDIUM.7 — Upload a rule set in chat** ([T-860](https://github.com/AWM-Development/QuestLog/issues/860), Blocked on T-859)
- **M-COMPENDIUM.8 — Upload a whole PDF book** (Gated on: G-851)

**Slice 3: homebrew**

- **M-COMPENDIUM.9 — Create and archive homebrew** ([T-861](https://github.com/AWM-Development/QuestLog/issues/861), Blocked on T-857)
- **M-COMPENDIUM.10 — Edit homebrew, with earlier versions kept** ([T-862](https://github.com/AWM-Development/QuestLog/issues/862), Blocked on T-861, [T-895](https://github.com/AWM-Development/QuestLog/issues/895))
- **M-COMPENDIUM.11 — House rules** ([T-863](https://github.com/AWM-Development/QuestLog/issues/863), Blocked on T-861)
- **M-COMPENDIUM.12 — Copy a monster or item into a campaign** ([T-864](https://github.com/AWM-Development/QuestLog/issues/864) the missing monster fields; [T-865](https://github.com/AWM-Development/QuestLog/issues/865) the copy, Blocked on T-857, T-864)
- **M-COMPENDIUM.13 — Item templates join the library** ([T-866](https://github.com/AWM-Development/QuestLog/issues/866), Blocked on T-861)

**Slice 4: the wiki on the website.** Later website work, not ticketed here: browse, filter, read, edit and upload in the browser. It waits on a mockup and on the website milestones.

### Ordering constraint

Slice 1 first: .1, then .2 and .4, then .3, then .5. Slices 2 and 3 can then overlap. .1, .6a, .11, .12a and .13 each add a migration, and the picker runs one of those at a time.

v1.10 (production readiness) waits for every other MCP version, so it now waits for this one too, unless Alex exempts it.

### Data and license

Rules text comes from [5e-bits/5e-srd-api](https://github.com/5e-bits/5e-srd-api) at `9fcc02e9`, and is checked against [ttrpg_srd_markdown](https://github.com/nemo-illusionist/ttrpg_srd_markdown) at `aebde23c`. Only SRD 5.1 text may be committed. Uploaded books, and text from them, never go in the repo, including in test fixtures.

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Not in this milestone

Character builder, automatic rules enforcement, dice, encounter balancing (G-049), loot tables, and sharing rule sets or homebrew with other people.
