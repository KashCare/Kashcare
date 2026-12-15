# KashCare (by Kashsam Data Solutions)

## Overview

**Product:** KashCare  
**Company:** Kashsam Data Solutions  
**Surface type:** Marketing website & clinical practice-management workspace  
**Audience:** Independent psychologists/therapists, group clinics, and school/college counselling teams (India-first, global-ready)  
**Brand character:** Calm, clinically trustworthy, token-driven presence sharing the Kashsam Data Solutions house typography and layout discipline with KashPadhai, paired with KashCare's clinical teal palette.

### Design Principles

- Consistency over novelty — reuse existing Kashsam patterns and `.kc-*` tokens before inventing new ones.
- Token-driven — every visual decision references a CSS custom property, not a magic number.
- Accessible by default — keyboard focus, ARIA landmarks, live regions, and 3:1+ UI contrast are baseline requirements.
- Clear path to action — one primary CTA per viewport, never stacked.

## Colors

### Neutrals & Surfaces (Kashsam Slate + Calm Clinical Canvas)

| Token | Value | Role |
|-------|-------|------|
| `--ease-app-text` / `--kc-text` | `#111827` / `#13201e` | Text Primary |
| `--ease-app-text-secondary` / `--kc-text-2` | `#374151` / `#34403d` | Text Secondary |
| `--ease-app-text-muted` / `--kc-text-3` | `#6B7280` / `#586663` | Muted / Captions |
| `--ease-app-surface` / `--kc-surface` | `#FFFFFF` | Card Surface |
| `--ease-app-bg` / `--kc-bg` | `#F4F7F6` | Page Canvas |
| `--ease-app-bg-soft` / `--kc-surface-2` | `#F8FAF9` | Soft Tint Section |
| `--ease-app-border` / `--kc-border` | `#DCDFE4` / `#E1E8E5` | Hairline Border |

### Brand & Clinical Semantic Palette

| Token | Value | Role |
|-------|-------|------|
| `--kc-primary` / `--ease-app-brand` | `#0B6E62` | Primary Clinical Teal |
| `--kc-primary-hover` / `--ease-app-purple` | `#0A5850` | Primary Hover / Deep Teal |
| `--kc-focus` / `--ease-app-violet` | `#0E8775` | Focus & Secondary Teal |
| `--kc-primary-soft` / `--ease-app-surface-soft` | `#E0F3EF` | Soft Teal Pill / Tint |
| `--kc-accent` / `--ease-app-pink` | `#B9532F` | Warm Coral Highlight |
| `--kc-success` / `--ease-app-green` | `#15803D` | Success / WhatsApp Status |
| `--kc-warning` | `#94540A` | Warning / Pending |
| `--kc-danger` | `#B42318` | Error / Destructive Only |

*(Clinical severity bands `--kc-sev-*` remain defined in `app/design-system.css` and are always paired with text labels.)*

## Typography

**Font stack:** `Outfit` (Display & headings via `--font-outfit`), `IBM Plex Sans` (UI & body via `--font-ibm-plex-sans`), `system-ui`, `sans-serif`

| Level | Size | Usage |
|-------|------|-------|
| `--text-xs` | `12px` | Captions, metadata, ticks |
| `--text-sm` | `14px` | Labels, secondary text, workspace body |
| `--text-base` | `16px` | Marketing body text (default) |
| `--text-lg` | `18px` | Subheadings, calculator values |
| `--text-xl` | `20px` | Card & section subheadings |
| `--text-2xl` | `24px` | Plan prices, metric callouts |
| `.kc-h2` | `clamp(2rem, 4.4vw, 3.2rem)` | Section headings (`Outfit`) |
| `.kc-h1` | `clamp(2.5rem, 6.2vw, 4.5rem)` | Hero display (`Outfit`) |

**Weight scale:** `400` · `500` · `600` · `700`

## Spacing

**Base unit:** `8px` (with `4px` micro step in workspace)

`--space-4: 8px` · `--space-5: 10px` · `--space-6: 12px` · `--space-7: 14px` · `--space-8: 16px` · `--space-9: 20px` · `--space-10: 24px` · `--space-11: 28px` · `--space-12: 32px` · `--space-13: 40px` · `--space-14: 48px` · `--space-15: 64px`

## Shapes

**Border radius:** `--radius-xs: 6px` · `--radius-sm: 12px` · `--radius-md: 16px` · `--radius-lg: 24px` · `--radius-xl: 32px` · `--radius-full: 9999px`

## Elevation

- **`--shadow-sm`:** `0 1px 2px rgba(17, 24, 39, 0.05)`
- **`--shadow-md`:** `0 10px 15px -3px rgba(17, 24, 39, 0.08), 0 4px 6px -4px rgba(17, 24, 39, 0.05)`
- **`--shadow-lg`:** `0 12px 28px rgba(11, 110, 98, 0.14)`
- **`--shadow-xl`:** `0 24px 56px -12px rgba(11, 110, 98, 0.22)`

## Motion

- **`--duration-fast`:** `150ms`
- **`--duration-base`:** `200ms`
- **`--kc-ease`:** `cubic-bezier(0.22, 1, 0.36, 1)`
- **`prefers-reduced-motion`:** Transitions and animations are disabled in `home.css` and `design-system.css`.

## Do's and Don'ts

### Do

- Reference tokens by CSS variable name (`var(--kc-primary)`, `var(--space-8)`), never raw hex/px values in components.
- Define all interactive states: `default`, `hover`, `focus-visible`, `active`, `disabled`.
- Write content in sentence case; reserve ALL CAPS for acronyms (`DPDP`, `MHCA`, `HIPAA`, `PHQ-9`, `GAD-7`, `SOAP`, `DAP`, `UPI`, `INR`).
- Keep clinical disclaimers and illustrative-data labels transparent wherever sample metrics or ROI projections appear.

### Don't

- Do not reintroduce leftover purple tokens (`#5B4BD6`, `#8349B7`) or mix arbitrary border-radius values.
- Do not nest interactive elements (e.g., buttons inside links).
- Do not stack more than one primary CTA per viewport.
- Do not use red (`--kc-danger`) for non-error UI — reserve it for destructive actions, overdue warnings, or severe clinical bands paired with text.

## Writing Tone

Calm, clinical, trustworthy, and outcome-focused. Avoid hype or coercive growth-marketing language (no review solicitation for therapy clients).

## Authoring Workflow & Definition of Done

When creating or updating any KashCare component:
1. State intent and map tokens (`colors`, `typography`, `spacing`, `radius`).
2. Define anatomy, variants, and responsive behavior (375px mobile to 1280px+ desktop).
3. Verify all states (`default`, `hover`, `focus-visible`, `active`, `disabled`, `loading`, `error`, `empty`).
4. Verify keyboard navigation (`Tab`, `Enter`, `Escape`, `Arrow` keys) and ARIA attributes (`aria-live`, `aria-pressed`, `role`).
5. Confirm zero horizontal overflow and passing lint/unit/build checks.
