---
id: ZAI:MOBILE-APP-SHELL-20261222
doc_type: change-request
title: Mobile app shell below 768px
status: approved
version: "0.1.0"
approved_on: "2026-12-22"
relations: [{"type":"references","target":"ZAI:ADR-125"},{"type":"references","target":"ZAI:FR-250"},{"type":"references","target":"ZAI:FR-061"}]
---

# Mobile app shell below 768px

## Approval

On 2026-12-22 the owner approved, in chat with the lead Claude session, the
18-frame [mobile design](../../architecture/mobile-app-shell/approved-mockup-20261222.html)
and the decisions recorded in
[ADR-125](../../decisions/ADR-125-MOBILE-APP-SHELL-BELOW-768PX.md). The lead
session relayed that approval to the authoring agent. There is no separate
signature. Frame 18 (FEFO/FIFO stock-method template) is not accepted for this
round. The wording of the requirement below was composed by the authoring agent
from those decisions.

## Approved statement

> Mobile app shell below 768px: the guarded Business shell renders one 56px
> header (Business quick switch, search, notifications), a labelled bottom
> navigation and a menu sheet instead of the domain bar, sidebar rail and
> breadcrumb strip. The bottom navigation puts Business Home first and the menu
> last, with up to three domains visible to the viewer in the selected Business
> between them in the fixed priority `commerce`, `inventory`, `projects`,
> `customer`, `procurement`, without user pinning; the menu sheet lists every
> other granted domain and holds profile and sign-out. A bottom sheet switches
> Business within the current Organization. Redesigned collection surfaces show
> cards instead of tables, and primary buttons use dark ink on amber. Desktop
> presentation, URLs, grants, route guards and business rules are unchanged.

## Delivery boundary

The canonical record uses `planned` delivery status. This note authorizes no
schema change, migration, production operation or deployment. The open items in
ADR-125 are not part of the statement.
