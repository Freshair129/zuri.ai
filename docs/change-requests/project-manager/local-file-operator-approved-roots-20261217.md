---
doc_type: change-request
title: Local file storage requires the bridge and an operator-approved root
status: approved
superseded_by: null
version: "0.1.0"
date: "2026-12-17"
risk: HIGH
prior_art:
  - docs/domains/project-manager/features/FR-045-managed-local-file-workspace.md (the feature this corrects)
  - docs/requirements/SEC-007.md (mounted-root containment)
  - docs/decisions/ADR-016-SQLITE-AUTHORITY-AND-MANAGED-LOCAL-FILE-WORKSPACE.md (D7/D8 local path and bridge decisions)
  - docs/change-requests/project-manager/portable-managed-files-20261014.md (path-flavour rules reused here)
approved_by: "Lead agent session, under owner-delegated authority (not human owner approval)"
---

# Local file storage requires the bridge and an operator-approved root

## Approval

On 2026-12-17 the lead session reviewed the managed local file code after the
installation opened public signup and assigned this correction to an implementing
agent. This note records that assignment as approval of the rule below. It is an
agent decision made by the lead session under the owner's delegated authority and
is NOT human owner approval; the owner may amend or withdraw it on review.

Approval covers the code, tests and documentation in this change. It grants no
schema change, migration, data change, production operation, environment change
on any host, or deployment. No requirement id is issued, renumbered or reworded:
the rule is a correction inside FR-045 and SEC-007, whose statements are unchanged.

## Why

FR-045 was designed for a local-first installation in which the person who
registers a mount also operates the machine. Mounted-root containment (SEC-007)
kept every file operation inside the mount, but the mount root itself was taken
from the Business owner and only normalised. With self-serve signup a Business
owner is no longer the machine's operator, so containment relative to a root the
caller chose does not bound what the server reads or writes on its own host.
`ZURI_LOCAL_FILE_BRIDGE` already expressed "this host offers local file access",
but gated only the reveal action.

## Rule

1. **Fail closed without the bridge.** Unless `ZURI_LOCAL_FILE_BRIDGE=1`, the
   server refuses every operation that reads or writes its own filesystem through
   a Business mount: registering or changing a mount, creating a `LOCAL_FILE`
   asset, relink, content read, reconcile, cache rebuild, reveal, and the local
   content half of binary backup export and restore. The refusal is a 403 with a
   fixed message. Listing mounts and file metadata stays readable. `MANAGED_BLOB`
   and `EXTERNAL_URL` are unchanged.
2. **Operator-approved roots.** With the bridge on, a mount root is accepted only
   when, after normalisation, it equals or is inside a root listed in
   `ZURI_LOCAL_FILE_MOUNT_ROOTS` (absolute roots separated by `;`). Comparison is
   segment-wise in the root's own path flavour — case-insensitive and
   separator-agnostic for Windows drive and UNC roots, case-sensitive for POSIX —
   and never across flavours. An unset or empty list refuses every root. A
   filesystem root is accepted only if the operator listed that root itself.
3. **Checked again on use.** The same test runs against the stored mount root on
   every create, relink, read, reconcile, cache rebuild, reveal, export and
   restore, and inside the filesystem port itself, so a mount row written before
   this change or edited in the database grants nothing. Wherever the filesystem
   is about to be touched the test is repeated on resolved real paths, so a
   symlink or junction inside an approved root cannot carry a mount out of it.
4. **No host paths in responses.** The content route answers known refusals with
   their 4xx and everything else with the shared generic 500; filesystem errors
   raised by the file services are replaced by path-free equivalents.

## Effect on existing installations

An installation that uses local file mounts must set both variables before this
change is deployed, or its `LOCAL_FILE` assets stop being readable and writable
until it does; no data is altered or deleted, and the rows become usable again
when the mount root is approved. An installation that never set the bridge was
already documented as having no local capability and loses only the previously
unintended ability to register mounts. Setting either variable on a host is an
operator action outside this approval.

## Verification boundary

Local unit and integration tests and repository governance establish the code
behaviour only. Hosted CI on the exact head, independent review of the diff, and
any deployment or host configuration are separate steps and are not claimed here.
