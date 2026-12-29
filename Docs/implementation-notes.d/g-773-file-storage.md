## g-773-file-storage — Uploaded files go to object storage (2026-12-29)

Decided in [G-773](https://github.com/AWM-Development/QuestLog/issues/773): Tigris, created through Fly, one bucket for dev and one for prod. T-845 builds it; until then a deploy deletes uploaded files. The buckets have no snapshots, so a deleted file can't be recovered.
