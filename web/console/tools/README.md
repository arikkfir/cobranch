# The Console's design tokens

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

## Changing a token

1. Change the variable or style in Figma. Every variable carries its CSS name in its `codeSyntax` (Web), which the export uses, so names never drift; a new variable needs one.
2. Run `figma-export.js` in the file: through an agent's Figma tool (`use_figma`), or pasted into a development plugin's code. Save what it returns, formatted (`jq .`), as `tokens.json`.
3. Run `go generate ./web/console/tools/...` and commit `tokens.json` and `tokens.css` together. The pull request names the Figma change it carries.

## What the export carries

| Figma | CSS |
|---|---|
| A variable | `--<codeSyntax>`: its value by its type, below, or `var(--…)` for an alias, whose number must have the same unit as that of the variable it names. A collection's first mode is the default (light); its `Dark` mode applies under the system's dark preference unless `data-theme="light"` is on `<html>`, and always under `data-theme="dark"`. |
| A colour variable | A hex colour. |
| A number variable | A length in `px`, except for a number that has no unit: one whose scope is an opacity (`OPACITY`, `COLOR_OPACITY`), which Figma keeps as a percentage, is a ratio (`42` is `0.42`), and one whose scope is a font weight (`FONT_WEIGHT`) is the number itself (`500`), in any collection. In the collection `Number`, every other number is itself too (`1.5`). |
| A timing variable | A duration in seconds (`0.15s`). |
| An easing variable | `linear`, `ease-in`, `ease-out`, `ease-in-out` or a `cubic-bezier(…)`. |
| A text style, such as `Body/Small Strong` | `--text-body-small-strong`, a `font` shorthand (`500 13px/18px var(--font-sans)`), and `--text-body-small-strong-tracking`, its `letter-spacing`. The style's typeface decides its font, whatever its name: JetBrains Mono is `--font-mono`, Inter `--font-sans`. |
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

The export doesn't read paint and grid styles, a text style's decoration, or an effect that is hidden.

The typefaces themselves, Inter and JetBrains Mono, are served with the Console (`public/assets/fonts.css`).

The Back-office draws with the same files: its image is built from `web/` and takes `tokens.css`, `fonts.css`, `fonts/` and `lib/brand.js` from the Console's (`web/back-office/Dockerfile`), so it needs no export of its own.
