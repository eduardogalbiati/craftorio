# Tailwind: how a screen is styled

The generated Tailwind stylesheet, its theme and breakpoints, the collision list, dynamic class names and the visual check (#872).

The renderer moves from 64 hand-written stylesheets to Tailwind v4 utilities, one screen (or a group
of small screens) per pull request. Phase 0 (#872) only adds the foundation: no screen changes.
The owner's decision: [decisions.md](../decisions.md) (2026-12-14).

## The stylesheet

- **A generator only**: `scripts/build-tailwind.js` compiles `packages/ui-kit/tailwind/tailwind.src.css`
  against the class names of the renderer's `.js` and `.html` files (every layer's page files, the
  connection window, `packages/shared`, and the `.jsx` sources of the 3D views in
  `packages/ui-kit/run3d` and `fronts/analyser/city3d`) into `packages/ui-kit/tailwind/tailwind.css`. No bundler, no
  CDN, no runtime JIT (the CSP is `script-src 'self'`). The `tailwindcss` package (dev dependency,
  pinned: another version writes another file) is called from Node; the scanner is the script's own,
  so no native binary is needed.
- **Committed and rebuilt**: `prepare`, `prestart` and `prebuild` run it (`npm run build:css` by hand);
  the `tailwind` rule of `npm run check` finds a committed file that is not current
  (`[fix: node scripts/build-tailwind.js]`). Without the dev dependency it says so and keeps the file.
- **Loaded last**: the desktop and web `index.html` (the Agents window is the same page) and the
  connection window link it after every other stylesheet, outside the `generated:styles` markers. It
  lives in `tailwind/` so `scripts/front-page.js` never lists it (nor the `.src.css`) among the
  screens' stylesheets.
- **Cascade layers**: the output is all `@layer theme / components / utilities`; the app's own
  stylesheets have no layer, so **an unlayered rule beats every utility**, whatever its order or
  specificity. That is why nothing changes in phase 0, and why a migrated screen deletes its own
  `.css` rules for the elements it restyles: a leftover rule silently wins.
- **No Preflight** (Tailwind's reset) until the last phase, so the screens not yet migrated keep
  their look.

## Theme and breakpoints

- Colours are the `:root` tokens of `style.css`, written as `var()` (`@theme inline`): `bg-bg`,
  `bg-panel`, `bg-panel-2`, `border-border`, `text-text`, `text-muted`, `text-accent`, `green`, `yellow`,
  `red`, `purple`, `orange`, `amber`, `info`. Tailwind's own palette is cleared.
- Spacing is 4 px a step (`gap-0.5` 2 px … `gap-3.5` 14 px, `p-4/5/6` 16/20/24 for blocks); type
  `text-xs` 11, `text-sm` 12, `text-base` 13, `text-lg` 14, `text-xl` 16; `rounded-md` is `--radius`,
  `rounded-sm` `--check-radius`; `font-mono` is `--mono`.
- Breakpoints, the same for every screen: `md` 1100 px (the window's minimum), `nav` 1200 (the area
  menu folds, #868), `lg` 1366, `xl` 1600. Containers (`@container`, `@md:`): xs 240, sm 320, md 480,
  lg 640, xl 800.

## How a screen is styled now

- Utilities in the markup (`class="flex md:grid gap-2 bg-panel text-muted"`).
- A pattern repeated across screens (`.btn`, `.card`, `.badge`, `.pill`, `.empty-state`, `.nav-item`,
  fields, tables) is one class written with `@apply` in `packages/ui-kit/tailwind/components.css`.
- **No new `.css` under `fronts/*/views/`**: the existing ones are frozen in `VIEW_CSS`
  (`scripts/tailwind-classes.js`), a list that only shrinks; a migration deletes the file and its line.
- **Whole class names only**: Tailwind finds a utility only when its full name is written somewhere.
  A file in `MIGRATED` never builds one (`'pill-' + tone`, `` `gap-${n}` ``): write a map of whole
  names, or list the variants with `@source inline("pill-{ok,warn}")` in `tailwind.src.css` and mark
  the line `tailwind: inline`. Each migration adds its files to `MIGRATED`.
- Arbitrary values and variants are found whole up to their `]`
  (`grid-cols-[repeat(auto-fill,minmax(180px,1fr))]`, `data-[state=open]:flex`, `[&>li]:p-2`), but the
  brackets hold no space and no nested `[…]`: write `_` for a space, as Tailwind asks.
- Layout tests see the utilities: `packages/ui-kit/test/css-layout.js` reads the cascade layers in
  their declared order (an unlayered rule beats a utility; `utilities` beats `components`), escaped
  names (`.md\:grid`) and the range media queries (`(width >= 1100px)`); pass
  `'tailwind/tailwind.css'` (or a compiled file) to `styleSheet([...])`. Its limit: the variants
  Tailwind writes as nested rules (`first:`, `last:`, `space-x-*`, `divide-*`, `[&>li]:`) are not
  seen, so a layout test cannot rely on them.

## Collisions

No prefix: a utility named like a class the app already defines or writes is never generated (the
`@source not inline` list in `tailwind.src.css`, one per line, sorted); the rule finds a new one. When
the screen that uses it migrates, the app class is renamed and the line removed.

| Name | The app | Tailwind |
|---|---|---|
| `block` | `.btn.block`: a full-width button | `display: block` |
| `fixed` | `.ag-skill.fixed`: a skill that cannot be removed | `position: fixed` |
| `grow` | a class written by the markup | `flex-grow: 1` |
| `hidden` | `display: none !important` | `display: none` |
| `inline` | `.r3d-primary.inline`: an inline 3D button | `display: inline` |
| `resize` | a class written by the markup | `resize: both` |
| `sr-only` | the same visually hidden box | the same |
| `transition` | `.orch-log .line.transition`: a state change line | a transition |
| `visible` | a class written by the markup | `visibility: visible` |

Names that are app classes only (`row`, `card`, `small`, `muted`, `mono`, `table-wrap`…) are no
utilities: they never collide but read like one, so a migration renames them too.

## The visual check

Each migration proves "no change" (or the intended one) with `npm run screenshot:diff -- --out <dir>
[--ref main] [--views run,backlog]` (`scripts/screenshot-diff.js`): every view of
`scripts/screenshot/views` at 1100×700, 1366×700 and 1920×1080, captured at the ref and as the
working tree is, and the share of pixels that differ (a channel moving more than 16 counts; above
0.1 % a capture fails). `--compare <before.png> <after.png>` compares one pair.
