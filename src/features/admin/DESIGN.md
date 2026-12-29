# Tiger 345 Admin: design contract

Tone: clean, premium, calm. Borrowed from Notion: warm paper, near-black ink, one action colour, hairlines and almost no shadow. Adapted to a tool that staff use one-handed during a shift. Tokens and classes live in `elera.css`; shared pieces live in `components/AdminCard.tsx`.

## Simplicity comes first

The user is a restaurant owner or staff member in the middle of service, not an analyst.

- **One job per screen.** The overview answers "what needs doing now". Do not add shortcuts to things the navigation already has.
- **One next step per order.** `getNextStep` decides the button; `OrderCards` renders it on every screen. At most two buttons per card.
- **Default to the work that is left.** Orders open on "Cần làm", not on history.
- **One row of filters.** Anything used less than daily goes inside `AdminMoreFilters`.
- **Rare actions are folded.** Editing a table or its QR code sits behind the row's "⋯" button.
- **Show a status only when it helps.** For example, connection state appears only when the connection is lost.
- Before adding an element, remove one or explain why the screen needs both.

## Principles

1. **One action colour.** Tiger indigo `--accent` means "you can act" or "selected". One solid button per card at most, only for the step that moves work forward.
2. **Colour is status.** Green, amber, orange, red and violet appear only in badges, switches and warnings. No coloured icon tiles or tinted heroes.
3. **Who and how much come first.** The customer or table name and the amount or time are the largest text on a record card. Codes and timestamps are quiet.
4. **No box inside a box.** Inside a panel, separate items with hairline rows. Supporting detail may use `.admin-inset` (tint, no border).
5. **Touch first.** Every control is at least 44px high. Nothing depends on hover.

## Tokens

| Role | Token | Value |
| --- | --- | --- |
| Page | `--canvas` | `#f9f9f8` |
| Card | `--surface` | `#ffffff` |
| Inset | `--sunken` | `#f6f5f4` |
| Hairline / field border | `--stroke` / `--stroke-strong` | `#e9e8e5` / `#d6d4cf` |
| Text | `--ink` / `--ink-secondary` / `--muted` | `#171716` / `#55534e` / `#6f6d68` |
| Action | `--accent` / `--accent-hover` / `--accent-soft` | `#234386` / `#1b3569` / `#eef2fa` |
| Status | `--success` `--warning` `--orange` `--danger` `--violet` | each has `-soft` and `-line` |

Tailwind's `slate`, `blue`, `emerald`, `amber`, `rose` (and related) palettes are remapped to these tokens inside `.admin-elera-scope`. Do not hardcode hex values in admin components; use `text-(--muted)` and similar.

## Type

Be Vietnam Pro, weights 400 and 600 only. Tabular figures everywhere; no monospace for prices, codes or times.

| Use | Size / line |
| --- | --- |
| Page title | 24/32, tablet 28/36 |
| Card title, amount, panel title | 17/24, 600 |
| Row title | 15/22, 600 |
| Controls | 14/20 (inputs 16px to prevent iOS zoom) |
| Meta | 13/20 |
| Badge, metric note | 12, the minimum |

Sentence case, no uppercase labels, no emoji as icons.

## Shape

Controls 8px, cards 12px, badges and filter chips fully round. Card padding 16px on phones, 20px from 768px.

## Devices

| | Phone, below 768px | Tablet, 768px and up |
| --- | --- | --- |
| Navigation | Bottom dock | Left side rail, 88px |
| Create order, refresh | Labelled create button in the Orders page, `+` elsewhere | Top bar only |
| Record cards | One column (two from 600px) | Two columns |

One action appears once per screen. Check 360, 425, 768, 820 and 1180px widths, plus a phone in landscape.

## Building blocks

| Need | Use |
| --- | --- |
| Page title and actions | `AdminPageHeader` |
| An order or booking | `.admin-card`: `-top` (code, badge), `-main` (title, figure), `-actions`, in `.admin-card-grid` |
| Tables, dishes, invoices | `.admin-panel.admin-rows` with one `.admin-row` each |
| Titled block with a list, table or form | `.admin-panel`, `.admin-panel-head`, then `.admin-rows` / `.admin-panel-body` |
| Key numbers | `.admin-metrics`: one card divided by hairlines |
| Status | `AdminBadge`; order and payment labels come from `orders/orderStatus.ts` |
| Nothing to show | `AdminEmpty` with the line-drawn tiger |
| 2 to 4 exclusive views | `.elera-scope-tabs` + `.elera-pill-scope` |
| Filters | `.admin-chip-row` + `.elera-filter-chip` (one scrolling line), extras in `AdminMoreFilters` |
| Buttons | `.elera-btn-primary`, `-secondary`, `-quiet`, `-danger`, `-danger-soft` |
| On/off | `.admin-toggle-row` (checkbox) or `.admin-switch` (`aria-pressed`) |

`elera-` is a historical prefix kept to avoid churn; new classes use `admin-`.
