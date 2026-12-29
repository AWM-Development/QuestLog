---
name: investigate
description: Investigator role. Answer a one-off question, reading the codebase when the question points at it. With no question, run /ungate.
argument-hint: "[question, error, file or ticket]"
disable-model-invocation: true
---

# Investigate

Request: $ARGUMENTS

## No request given

If the request above is empty, invoke the `ungate` skill and follow it. Nothing else in this file applies.

## Request given

1. Answer that question only. Read the code, docs, tickets and history it points at; `Docs/ARCHITECTURE.md` says where things live.
2. Change nothing: no edits, commits, branches or ticket moves. If a fix or a ticket is warranted, say so and let Alex decide.
3. Lead with the answer. Cite `file:line`, and separate what you verified from what you inferred.
4. The repo is public: never describe a security hole here. File it privately, the one change this skill makes (`Docs/AUTOPILOT_MANDATE.md` § 6).
