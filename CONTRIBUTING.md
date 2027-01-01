# Contributing to Bagaj

Bug reports and pull requests are welcome. Open an issue first for anything larger than a small fix, so we agree on the direction before you write the code.

## Before you open a pull request

```sh
npm install
npm test && npm run test:sqlite && npm run typecheck && npm run build
```

Keep one change per pull request and describe what it changes for someone using Bagaj.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Report a security problem privately, as described in [SECURITY.md](SECURITY.md).

## Commit and pull request titles

Write commit subjects and pull request titles in English using `type(scope)!: description`: a lowercase alphabetic type, an optional non-empty scope without spaces or parentheses, an optional `!` for a breaking change, a colon and space, and a description starting with a non-whitespace character. CI checks the pull request title, every commit message against conventional commit rules, and the code. The checks on commit messages and code also run on every push to `main`.

Examples:

- `feat(search): add saved searches`
- `fix!: remove the legacy endpoint`

## Format and lint

Format the code, then run the same checks as CI. A warning fails the checks.

```sh
npm run format && uvx ruff@0.17.8 format .
npm run format:check && npm run typecheck
uvx ruff@0.17.8 check . && uvx ruff@0.17.8 format --check .
npx --yes @biomejs/biome@2.6.12 lint --error-on-warnings .
uvx --from actionlint-py==1.7.12.25 actionlint
```

Optionally install Lefthook and run `lefthook install` to format and check staged files, types and commit messages on commit, and run all these checks on push. The hooks need `npm install`.

To skip formatting commits in `git blame`, run `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

## Releases

Update the version in `server.json`, then add it to `CHANGELOG.md`, here `1.1.0`:

```sh
git fetch --tags
echo '{"version":"1.1.0"}' > /tmp/version.json
npx --yes --package conventional-changelog@8.1.3 --package conventional-changelog-conventionalcommits@10.4.3 \
  conventional-changelog -p conventionalcommits -c /tmp/version.json
```

The new section lands above the title: move `# Changelog` back to the first line. Once the change is merged, publish the release with generated notes, which credit the contributors:

```sh
gh release create v1.1.0 --generate-notes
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
