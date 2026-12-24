---
id: ZAI:TABLET-POS-LAYOUT-20261225
doc_type: change-request
title: Tablet POS layout from 768px to 1279px
status: approved
version: "0.1.0"
approved_on: "2026-12-25"
relations: [{"type":"references","target":"ZAI:ADR-125"},{"type":"references","target":"ZAI:FR-183"},{"type":"references","target":"ZAI:FR-299"}]
---

# Tablet POS layout from 768px to 1279px

## Approval

On 2026-12-25 the owner was shown five rendered frames of the
[tablet POS mockup](../../architecture/mobile-app-shell/approved-mockup-pos-tablet-20261225.html)
in chat and approved it. The lead Claude session relayed that approval to the
authoring agent. There is no separate signature. The approval is of the mockup;
the wording of the requirement below was composed by the authoring agent from
the mockup and the lead session's task, and was not separately shown to the
owner. Decisions are recorded in
[ADR-125](../../decisions/ADR-125-MOBILE-APP-SHELL-BELOW-768PX.md) D8.

## Approved statement

> Tablet point of sale from 768px to 1279px: only the `/commerce/pos` route
> replaces the context bar, domain bar, sidebar and breadcrumb strip with
> one compact header, a narrow icon rail and a menu drawer that keeps every
> destination and control of that chrome reachable under the existing
> grants. Products are tiles, three columns in landscape and two in
> portrait; the cart is a panel fixed on the right whose total and primary
> button stay visible while its lines scroll, and payment and result replace
> the panel content, with an on-screen numeric keypad for cash. A width
> change never loses the cart, the block after an unanswered checkout or the
> result, and never permits a second sale. Widths below 768px and from
> 1280px, other pages, URLs, APIs, grants and business rules are unchanged.

## Delivery boundary

The canonical record uses `planned` delivery status. This note authorizes no
API, schema, grant or business-rule change, no production operation and no
deployment.
