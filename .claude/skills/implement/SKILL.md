---
name: implement
description: Implementor role, the default for any work that is not investigation or orchestration.
argument-hint: "[task or ticket id]"
disable-model-invocation: true
---

# Implement

Task: $ARGUMENTS (if empty, ask what to build)

1. Follow `AGENTS.md`, including session isolation and TDD.
2. For a ticket, its plan and files in scope are the boundary. Use the `tdd-loop` skill. With `ticketSource: issues`, see `Docs/tickets/TICKET_SPEC.md` § "Tickets as GitHub issues".
3. Before writing something new, check `Docs/PATTERNS.md` and search for an existing one.
4. Stay inside the task. Report other problems you notice instead of fixing them.
5. Show real lint, typecheck and test output before saying it is done. Never merge a PR.
