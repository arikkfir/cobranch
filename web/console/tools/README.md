# The Console's tools

The generator of the Console's [design tokens](#design-tokens), the tool that takes [pictures of its pages](#pictures-of-the-pages), and the one that [checks every page](#the-check-of-every-page).

## Design tokens

The Figma file of Cobranch's design system ([design](../../../docs/cobranch/designs/design-system.mdx)) is the source of every colour, size, radius, text style and shadow the Console draws with. They reach the Console in one direction, by export:

```mermaid
flowchart LR
  F[Figma file<br/>variables, text and effect styles] -->|figma-export.js<br/>run in the file| J[tokens.json]
  J -->|go generate<br/>tokens/| C[public/assets/tokens.css]
  C --> P[console.css, components, pages<br/>var&#40;--color-…&#41;, var&#40;--text-…&#41;]
```

| File | What it is |
|---|---|
| `figma-export.js` | A Figma Plugin API script that reads the file's local variables, text styles and effect styles and returns them as JSON. It only reads. |
| `tokens.json` | Its output, committed as the record of what the Console was last generated from. |
| `tokens/` | The generator: `go generate ./web/console/tools/...` writes `public/assets/tokens.css` from `tokens.json`. CI's generated-code check fails when they differ. |

### Changing a token

1. Change the variable or style in Figma. Every variable carries its CSS name in its `codeSyntax` (Web), which the export uses, so names never drift; a new variable needs one.
2. Run `figma-export.js` in the file: through an agent's Figma tool (`use_figma`), or pasted into a development plugin's code. Save what it returns, formatted (`jq .`), as `tokens.json`.
3. Run `go generate ./web/console/tools/...` and commit `tokens.json` and `tokens.css` together. The pull request names the Figma change it carries.

### What the export carries

| Figma | CSS |
|---|---|
| A variable | `--<codeSyntax>`: a colour, `px` for a number, or `var(--…)` for an alias. A collection's first mode is the default (light); its `Dark` mode applies under the system's dark preference unless `data-theme="light"` is on `<html>`, and always under `data-theme="dark"`. |
| A text style, such as `Body/Small Strong` | `--text-body-small-strong`, a `font` shorthand (`500 13px/18px var(--font-sans)`), and `--text-body-small-strong-tracking`, its `letter-spacing`. `Code/*` styles are in `--font-mono`, the others in `--font-sans`. |
| An effect style, such as `Focus/Ring` | `--shadow-focus-ring`, a `box-shadow` whose colours are the variables they're bound to, so it follows the theme. |

The typefaces themselves, Inter and JetBrains Mono, are served with the Console (`public/assets/fonts.css`).

The Back-office draws with the same files: its image is built from `web/` and takes `tokens.css`, `fonts.css`, `fonts/` and `lib/brand.js` from the Console's (`web/back-office/Dockerfile`), so it needs no export of its own.

## Pictures of the pages

`shots/shots.js` takes pictures of a set of the Console's pages on the [local stack](../../../README.md#the-local-stack), light and dark, and lays each page's pictures out on one sheet, for a branch's description:

```mermaid
flowchart LR
  M["main's stack<br/>port 8444"] -->|shots.js before| D[pictures/&lt;set&gt;/]
  B["the branch's stack<br/>port 8443"] -->|shots.js after| D
  F[Figma screen] -->|exported by hand| D
  D -->|every run| S["a sheet per page<br/>Figma, before, after"]
  S -->|file on the branch's issue| P[The branch's description]
```

It needs Playwright and the Chromium of its version, once per checkout, unless the machine has Playwright 1.63 on its `NODE_PATH`:

```bash
(cd web/console/tools/shots && npm ci && npx playwright install chromium)
```

Then, from the branch's checkout:

```bash
git worktree add ../cobranch-main origin/main
STACK_PORT=8444 ../cobranch-main/dev/stack.sh up
dev/stack.sh up
STACK_PORT=8444 node web/console/tools/shots/shots.js before issues
node web/console/tools/shots/shots.js after issues
node web/console/tools/shots/shots.js after issues --width 390 --height 844    # a phone
```

- **A set** is a line of `shots/pages.json`: the pages' paths, and the demo user who sees them, or `null` for a visitor. A page that needs a picture and has none goes there.
- **A picture** is taken once the page says it is drawn, in a browser that has seen no other page. A page that isn't drawn within 30 seconds, or that throws an error, leaves no picture, and fails the run once the others are taken.

### Where pictures live

| File in `shots/pictures/<set>/` | What it is |
|---|---|
| `<page>-<width>x<height>-<light or dark>-before.png`, `-after.png` | The page before the change and after it |
| `<page>-<width>x<height>-<light or dark>-figma.png` | Its Figma screen, exported at 1x under this name; `shots.js sheet <set>` then lays the sheets out again |
| `<page>-<width>x<height>.png` | The sheet: Figma, before and after side by side, light above dark, at full size |

`<page>` is the path with a hyphen for whatever isn't a letter or a digit, `acme-issues-ACME-2`, and `root` for `/`.

Git ignores `pictures/`: every branch would add megabytes that every clone then keeps. A branch's sheets are files on its issue, open to whoever reads the issue, and its description shows each one, linked to itself so that it opens at full size: `[![Issues, Figma beside before and after](<address>)](<address>)`. Only a picture that a design page shows is committed, beside that page.

## The check of every page

`shots/check.js` opens every page of the Console on the local stack, light and dark, in a browser that has seen no other page, and fails when one isn't right. Job `test-console` runs it ([the design](../../../docs/cobranch/designs/repository.mdx#the-console-in-a-browser)), and so may you, on the packages the pictures need:

```bash
dev/stack.sh up
node web/console/tools/shots/check.js
```

It names each page as it is done, with what is wrong with it: an error the page threw or logged, a landmark it lacks, a document or a linked message it doesn't draw as it should. After the last page it names each `var(--…)` without a fallback that nothing defines, with the stylesheet that uses it. It stops early once eight pages didn't draw.

- **A page under `pages/org/` or `pages/repo/` is opened at its module's own address,** with no line to add, and fails when another shows there. Any other goes in `shots/pages.json`: one of something, such as a commit or an issue, a view of a page (`?tab=changes`) or one a visitor sees.
- **A module whose own address leads to another page** says so in `movedPaths` of `check.js`: one that moved, or one of something, whose address without it shows the page above.
- **A page is checked once it is drawn:** its main part holds something, nothing on it is busy or hidden until a read answers, its documents and their diagrams are whole, and no read that would draw more of it is in flight.
- **A document's styles** are the elements `styledElements` of `check.js` names, each with a property that is the browser's own when the Console's rules don't reach the element.
