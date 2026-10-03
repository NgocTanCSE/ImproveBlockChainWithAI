# Brutalist CRT Terminal — Design System

> Tactical Telemetry Mode cho Blockchain AI Sentinel
> Dựa trên brutalist-skill: Swiss industrial print + military aerospace HUD

## 1. Color Palette

| Purpose | Hex | CSS Var |
|---|---|---|
| Background (CRT off) | `#0A0A0A` | `--bg-primary` |
| Panel substrate | `#1A1A1A` | `--bg-panel` |
| Elevated panel | `#2A2A2A` | `--bg-elevated` |
| Grid cell | `#1E1E24` | `--bg-grid` |
| Border (weak) | `#525262` | `--border-weak` |
| Border (warm) | `#8888A0` | `--border-warm` |
| Text primary (phosphor) | `#EAEAEA` | `--text-primary` |
| Text secondary | `#A9A9B3` | `--text-secondary` |
| Text muted | `#525262` | `--text-muted` |
| Alert / Critical (red) | `#E61919` | `--accent-red` |
| Risk: Critical | `#E61919` | `--risk-critical` |
| Risk: High | `#FF8833` | `--risk-high` |
| Risk: Medium | `#4AF626` | `--risk-medium` |
| Risk: Low | `#525262` | `--risk-low` |

## 2. Typography

- **Headers**: Inter (font-sans), uppercase, font-black, tight tracking (`-0.03em`)
  - h1: `clamp(2.5rem, 6vw, 4rem)` — page title
  - h2: `1.5rem` — section title
  - h3: `1.125rem` — panel title
  - h4: `0.875rem` — subsection label
- **Body/Data**: JetBrains Mono (font-mono), `0.875rem` (14px), uppercase
  - All metadata, addresses, amounts, timestamps
- **No gradients, no italic** — text is mechanical

## 3. Layout Principles

- **Rigid CSS Grid**: `display: grid; gap: 1px;` with contrasting parent/child backgrounds
- **Visible compartmentalization**: `2px solid` borders between zones
- **90-degree corners**: `border-radius: 0` — ALL elements
- **No shadows, no glassmorphism, no blur**

## 4. Component Patterns

### Panel Frame
```tsx
<div className="panel-thick" data-label="[ ALERT QUEUE ]">
  <div className="panel-title">ALERT QUEUE</div>
  <div className="panel-body">...</div>
</div>
```

### Data Table
```tsx
<table className="data-table">
  <thead>
    <tr>
      <th>TX HASH</th><th>FROM</th><th>TO</th>
      <th>VALUE</th><th>RISK</th><th>STATUS</th>
    </tr>
  </thead>
</table>
```

### Status Badge
```tsx
<span className={`badge badge-${riskLevel.toLowerCase()}`}>HIGH</span>
```

### ASCII Bracket Label
```
[ WALLET ANALYSIS // ETH-MAINNET // BLOCK 18473920 ]
```

## 5. Visual Effects (CSS-only, no JS)

- **CRT scanline overlay**: `repeating-linear-gradient` on `body::before`
- **Mechancial noise texture**: SVG `feTurbulence` on `body::after`
- **No hover animations** — changes are immediate (mechanical response)

## 6. Component Inventory

| Component | File |
|---|---|
| `BrutalistPanel` | `components/ui/brutalist-panel.tsx` |
| `DataTable` | `components/ui/data-table.tsx` |
| `StatusBadge` | `components/ui/status-badge.tsx` |
| `RiskDial` | `components/ui/risk-dial.tsx` |
| `AsciiLabel` | `components/ui/ascii-label.tsx` |
| `TerminalInput` | `components/ui/terminal-input.tsx` |
| `BrutalistButton` | `components/ui/brutalist-button.tsx` |
| `AsciiChart` | `components/ui/ascii-chart.tsx` |

## 7. Page Templates

| Page | Route | Key Sections |
|---|---|---|
| Admin Dashboard | `/admin/dashboard` | Header bar, metrics grid, alert table, wallet table, AI analyst panel |
| User Dashboard | `/user/dashboard` | Header bar, personal metrics, wallet list, risk alerts |
| Wallet Detail | `/insights/wallet/[address]` | Header bar, wallet metadata, transaction table, risk breakdown, AI insight |
| Diagnostics | `/admin/diagnostics` | Header bar, system health grid, pipeline metrics, audit logs |
| Alerts | `/admin/history` | Header bar, alert table, severity filters, case assignment |
