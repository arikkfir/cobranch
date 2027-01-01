# The Console's tools

The generator of the Console's [design tokens](#design-tokens), the tool that takes [pictures of its pages](#pictures-of-the-pages), and the one that [checks every page](#the-check-of-every-page).

## Design tokens

The Figma file of Cobranch's design system ([design](../../../docs/cobranch/designs/design-system.mdx)) is the source of every colour, size, radius, text style, shadow, blur, duration and easing the Console draws with. They reach the Console in one direction, by export:

```mermaid
flowchart LR
  F[Figma file<br/>variables, text and effect styles] -->|figma-export.js<br/>run in the file| J[tokens.json]
  J -->|go generate<br/>tokens/| C[public/assets/tokens.css]
  C --> P[console.css, components, pages<br/>var&#40;--color-…&#41;, var&#40;--text-…&#41;]
```

| File | What it is |
|---|---|
| `figma-export.js` | A Figma Plugin API script that reads the file's local variables, text styles and effect styles and returns them as JSON. It only reads. |
| `tokens.json` | Its output, committed as the record of what the Console was last generated from. The repository's `.gitattributes` marks it as generated, which JSON can't say itself, so [reviews](../../../docs/cobranch/designs/reviews.mdx) leave it out. |
| `tokens/` | The generator: `go generate ./web/console/tools/...` writes `public/assets/tokens.css` from `tokens.json`. CI's generated-code check fails when they differ. The first line of `tokens.css` says it is generated, so reviews leave it out too. |

### Changing a token

1. Change the variable or style in Figma. Every variable carries its CSS name in its `codeSyntax` (Web), which the export uses, so names never drift; a new variable needs one.
2. Run `figma-export.js` in the file: through an agent's Figma tool (`use_figma`), or pasted into a development plugin's code. Save what it returns, formatted (`jq .`), as `tokens.json`.
3. Run `go generate ./web/console/tools/...` and commit `tokens.json` and `tokens.css` together. The pull request names the Figma change it carries.

### What the export carries

| Figma | CSS |
|---|---|
| A variable | `--<codeSyntax>`: its value by its type, below, or `var(--…)` for an alias, whose number must have the same unit as that of the variable it names. A collection's first mode is the default (light); its `Dark` mode applies under the system's dark preference unless `data-theme="light"` is on `<html>`, and always under `data-theme="dark"`. |
| A colour variable | A hex colour. |
| A number variable | A length in `px`, except for a number that has no unit: one whose scope is an opacity (`OPACITY`, `COLOR_OPACITY`), which Figma keeps as a percentage, is a ratio (`42` is `0.42`), and one whose scope is a font weight (`FONT_WEIGHT`) is the number itself (`500`), in any collection. In the collection `Number`, every other number is itself too (`1.5`). |
| A timing variable | A duration in seconds (`0.15s`). |
| An easing variable | `linear`, `ease-in`, `ease-out`, `ease-in-out` or a `cubic-bezier(…)`. |
| A text style, such as `Small/Medium` | `--text-small-medium`, a `font` shorthand (`500 13px/20px var(--font-sans)`), and `--text-small-medium-tracking`, its `letter-spacing`. The style's typeface decides its font, whatever its name: JetBrains Mono is `--font-mono`, Inter `--font-sans`. |
| An effect style's shadows, such as `Focus/Ring`'s | `--shadow-focus-ring`, a `box-shadow` whose colours are the variables they're bound to, so it follows the theme. |
| An effect style's background blur, such as `Glass`'s | `--blur-glass`, the `blur(…)` of a `backdrop-filter`, half Figma's radius, as CSS measures a blur (`36` is `blur(18px)`). Another filter goes beside it: `backdrop-filter: var(--blur-glass) saturate(1.4)`. |

A variable, text style or effect that the generator can't write fails it, with an error that names it:

- a mode other than `Dark` beyond a collection's first
- a number whose scopes ask for different units, such as a width's and an opacity's, or an alias of a number in another unit: a primitive needs the scope of the variables that name it
- two variables with one CSS name
- a colour with an opacity of its own beside it
- a text or boolean variable
- a spring, one of Figma's Back curves, or its preset `GENTLE`, `QUICK`, `BOUNCY`, `SLOW` or `HOLD`: draw it as a custom curve
- a layer blur or a progressive one, a text case, or a typeface the Console doesn't serve

The export doesn't read paint and grid styles, a text style's decoration, an effect that is hidden, or a style under `Docs/`, which letters the file's own pages and no screen.

The typefaces themselves, Inter and JetBrains Mono, are served with the Console (`public/assets/fonts.css`).

The Back-office draws with the same files: its image takes `tokens.css`, `fonts.css`, `fonts/` and `lib/brand.js` from the Console's (`web/back-office/Dockerfile`), so it needs no export of its own.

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

- **A set** is an entry of `shots/pages.json`: the pages' paths, each on a line of its own, so that branches that add pages merge, and the demo user who sees them, or `null` for a visitor. A path has `*` in place of an ID, which each stack makes anew: `/orchard/storefront/environments/*` is the first environment that the page above it links to. A page that needs a picture and has none goes there.
- **A picture** is taken once the page says it is drawn, in a browser that has seen no other page. A page that isn't drawn within 30 seconds, or that throws an error, leaves no picture, and fails the run once the others are taken.

### Where pictures live

| File in `shots/pictures/<set>/` | What it is |
|---|---|
| `<page>-<width>x<height>-<light or dark>-before.png`, `-after.png` | The page before the change and after it |
| `<page>-<width>x<height>-<light or dark>-figma.png` | Its Figma screen, exported at 1x under this name; `shots.js sheet <set>` then lays the sheets out again |
| `<page>-<width>x<height>.png` | The sheet: Figma, before and after side by side, light above dark, at full size |

`<page>` is the path with a hyphen for whatever isn't a letter or a digit, `acme-issues-ACME-2`, `id` for a `*`, and `root` for `/`.

Git ignores `pictures/`: every branch would add megabytes that every clone then keeps. A branch's sheets are files on its issue, open to whoever reads the issue, and its description shows each one, linked to itself so that it opens at full size: `[![Issues, Figma beside before and after](<address>)](<address>)`. Only a picture that a design page shows is committed, beside that page.

## The check of every page

`shots/check.js` opens every page of the Console on the local stack, light, then turns it dark, and fails when it isn't right. The browser keeps the Console's files from one page to the next, and nothing else that a page stored. Job `test-console` runs it ([the design](../../../docs/cobranch/designs/repository.mdx#the-console-in-a-browser)), and so may you, on the packages the pictures need:

```bash
dev/stack.sh up
node web/console/tools/shots/check.js
```

It names each page as it is done, with how many requests it holds open and what is wrong with it: an error the page threw or logged, a landmark it lacks, a document or a linked message it doesn't draw as it should, more requests than it may hold, a list it follows that doesn't wait for a change, a window it is wider than, or whose shell isn't the one for its width. After the last page it names each `var(--…)` without a fallback that nothing defines, with the stylesheet that uses it. It stops early once eight pages didn't draw.

- **A page under `pages/org/`, `pages/repo/` or `pages/settings/` is opened at its module's own address,** with no line to add, and fails when another shows there. Any other goes in `shots/pages.json`: one of something, such as a commit or an issue, a view of a page (`?tab=changes`) or one a visitor sees.
- **A module whose own address leads to another page** says so in `movedPaths` of `check.js`: one that moved, or one of something, whose address without it shows the page above.
- **A page is checked once it is drawn:** its main part holds something, nothing on it is busy, a button apart, or hidden until a read answers, its documents and their diagrams are whole, and no read that would draw more of it is in flight.
- **A page may hold three requests open,** reads that wait for a change and streams, besides the shell's. They are counted once the page is drawn, and again once the check has opened the chat with an agent over it: what the page holds more with it is the chat's, two at most, and what it holds of its activity is the activity's, two at most. A request that differs from one of the page's in its query alone is still the page's, as an issue list follows its groups in turns, two at a time. Those pages that hold more today are in the design's table [Pages over the budget](../../../docs/cobranch/designs/flow.mdx#pages-over-the-budget), which `shots/budget.js` reads: a branch that makes one hold fewer lowers its number there. The last lines of a run name each page that held fewer than its number, and a row at whose address no page opened, which fails the run. What the shell holds comes first, for each viewer: two at most, with its menus closed, with each of the island's open and with the palette open. [The design](../../../docs/cobranch/designs/flow.mdx#held-requests) says how the two are told apart, and why one moment is enough.
- **A list a page follows waits.** The page asks for it again with its ETag and `waitSeconds`, and the API answers once it changes, or once the wait is over. An API operation that takes no `waitSeconds` says at once that nothing changed, and the page asks again and again, so one that answers so before half its wait is a problem.
- **A live log follows its end.** Nothing on the stack runs, so `shots/livelog.js` answers the browser itself for a run of the demo data as if it still ran, and streams its log in batches: a reader at the page's end stays there, and one who scrolled up stays where they are.
- **No page scrolls sideways** in a window 1440 or 390 pixels wide, the widths the design draws, nor 1200, the narrowest with an activity beside the page, nor 1101, the narrowest with an issue's panel beside the list, nor 1024, nor 768 or 767, the narrowest that isn't a phone's and the widest that is, nor 360, a small phone's. The check changes the window's width last, with the chat with an agent open over the page. What is wider than the page scrolls inside its own card, or wraps.
- **The shell is the one for the window,** at each of those widths: the island from 768 pixels, and a phone's header and bar under it. An issue's side panel lies clear of them. The window cuts no edge of the chat with an agent.
- **A document's styles** are the elements `styledElements` of `check.js` names, each with a property that is the browser's own when the Console's rules don't reach the element.
