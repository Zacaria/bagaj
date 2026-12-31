# Contributing to Bagaj

Bug reports and pull requests are welcome. Open an issue first for anything larger than a small fix, so we agree on the direction before you write the code.

## Before you open a pull request

```sh
npm install
npm test && npm run test:sqlite && npm run typecheck && npm run build
```

Keep one change per pull request and describe what it changes for someone using Bagaj.

## Commit and pull request titles

Write commit subjects and pull request titles in English using `type(scope)!: description`: a lowercase alphabetic type, an optional non-empty scope without spaces or parentheses, an optional `!` for a breaking change, a colon and space, and a description starting with a non-whitespace character. CI checks the pull request title, every commit message against conventional commit rules, and the code.

Examples:

- `feat(search): add saved searches`
- `fix!: remove the legacy endpoint`

## Lint

Run the same code checks locally:

```sh
uvx ruff@0.17.8 check .
npx --yes @biomejs/biome@2.6.12 lint .
```

Optionally install Lefthook and run `lefthook install` to check staged files and commit messages on commit, and all code on push.

## Releases

Create GitHub releases with generated notes, which credit the contributors:

```sh
gh release create <tag> --generate-notes
```

## Contributor agreement

Bagaj is published under the AGPL-3.0 by HAVESOMECODE, which also sells a commercial licence of the same code. To keep that possible, every contribution is accepted only under this agreement. By opening a pull request, you agree to it:

1. You grant HAVESOMECODE (SIREN 879 252 336, France) a perpetual, worldwide, non-exclusive, free of charge, irrevocable licence to use, copy, modify, publish, distribute, sublicense and relicense your contribution, under the AGPL-3.0 or under any other licence, including proprietary commercial licences.
2. You grant HAVESOMECODE and every recipient of Bagaj a licence under any patent you hold that your contribution would infringe, on the same terms.
3. You keep the copyright of your contribution and may use it as you wish elsewhere.
4. You confirm the contribution is your own work, or that you have the right to submit it under these terms (for example, your employer agrees). If it includes third-party code, name it and its licence in the pull request.
5. Your contribution is provided as is, without warranty.

Write « I agree to the Bagaj contributor agreement » in your first pull request. Pull requests without it cannot be merged.

Questions about the agreement or the commercial licence: z@havesomecode.io.
