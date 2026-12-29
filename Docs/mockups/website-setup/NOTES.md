# Setup: interaction notes

Read with `Docs/DESIGN_SYSTEM.md`. Content is invented sample data.

| File | State |
|---|---|
| `index.html`, `screenshot.png` | The campaign menu, open |
| `new-campaign.html` | Creating a campaign |
| `empty-campaign.html` | A campaign with nothing in it |
| `settings.html` | Settings |

- The app opens in the current campaign, not on a list of campaigns.
- The menu closes on Esc or when focus leaves it.
- A new campaign needs only a name. It opens on the empty state, which offers two starts: add a source, or add someone or somewhere. Play and Prep show the same two starts until something exists.
- Settings save on change and say "Saved". There is no Save button.
