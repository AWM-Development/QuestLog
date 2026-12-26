# Page format

## The wiki is a copy

Pages are written in `Docs/wiki/` in the repository and published to the GitHub wiki after a merge to `develop`. The publish makes the wiki match the folder, deletions included, so anything edited, added or removed on GitHub is overwritten. Change a page through a pull request.

The repository is public, and so is every page.

## One page per area or concept

- A page says what is true now, and why.
- When that changes, rewrite the page. Never append a dated entry or keep the old account below the new one.
- Name the ticket ids behind its decisions, such as `T-672`, so that a search for an id finds the page.

## Files and links

- The folder is flat: no subfolders.
- Only `.md` files are published.
- The file name is the page name, with hyphens for spaces: `Page-format.md` is the page "Page format".
- Link to another page by its name without `.md`: `[Page format](Page-format)`.
- List a new page in `_Sidebar.md`.
- A test checks that every page link in `Home.md` and `_Sidebar.md` names a page that exists.
