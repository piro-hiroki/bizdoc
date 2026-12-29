---
name: bizdoc
description: Create business documents (invoices, receipts, estimates, delivery notes, or any fixed-form document) as PDFs from YAML or TypeScript. Use when asked to make an invoice or receipt, adjust where things sit on a document, or add a new kind of document.
---

# Making documents with bizdoc

The command is `node <bizdoc>/src/cli.ts`. Always pass `--json` and read the result. Add `--lang en` (or `ja`) to choose the language of issues and hints.
If the `bizdoc_*` MCP tools are available, use them instead: the steps are the same (`bizdoc_schema`, `bizdoc_lint`, `bizdoc_preview`, `bizdoc_build`).

## Make one document

1. Run `kinds` to see the available kinds, then `schema <kind>` to read the fields. Do not guess field names.
2. Write the data as YAML. **Do not write totals or tax** — they are computed. Unit prices are whole yen.
3. Run `lint <data> --json`. Fix every `error` using its `hint`. Report each `warning` to the person.
4. Run `preview <data> --json`. Open the PNGs listed in `outputs` and check for overlaps, overflow and blanks.
5. Run `build <data> -o <path>`. The extension picks the format: `.pdf`, `.png` or `.svg` (images are one file per page).

Never invent values the person did not give you (registration numbers, bank details, amounts, dates). Ask.

## Adjust a layout

1. Copy a built-in layout from `src/layouts/<name>.yaml` and reference it with `layout: ./<file>.yaml` in the data.
2. Run `preview --grid` to get a 10 mm grid. Units are millimetres; the origin is the top-left corner.
3. `boxes` in the `--json` output gives the page, position and size each element actually took. Use it to detect overlaps.
4. For anything that sits under a table, use `below: <table id>` instead of a fixed `y`.
5. Elements stack in the order written. Put a seal after the name it should cover.
6. A table that may exceed one page needs `flow: true`.

## Add a kind of document

- No schema or computation needed: leave `type` out of the data and provide a `layout:` (see `examples/cover-letter.yaml`).
- Otherwise write `kinds/<name>.ts` with `defineDoc` (see `examples/typed/work-report.ts`, or `examples/kinds/certificate.ts` for a kind with a YAML layout).
  Use `z.strictObject` so misspelled keys are errors, and run `npm run typecheck`.

## Do not

- Say a document is legally or fiscally correct because `lint` passed. It checks form only.
- Create a seal or logo image yourself and use it on a real document.
