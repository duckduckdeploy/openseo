# Contributing

Thanks for helping. Bug reports, ideas and code are all welcome.

- **Bugs and ideas:** open an [issue](https://github.com/duckduckdeploy/openseo/issues/new/choose).
- **Security problems:** report them privately, as [SECURITY.md](SECURITY.md) explains.
- **Larger changes:** open an issue first, so nobody builds something that does not fit.

## Set up

You need Node 26+, pnpm 10 and Docker (for Postgres). The
[Development section of the README](README.md#%EF%B8%8F-development) has the commands and a map of
the folders. The tests need no database, network or API keys, and there is a stand-in for the data
provider, so you can work without paying for lookups.

## Pull requests

1. Fork the repository and branch from `main`.
2. Keep to one change per pull request, and follow the style of the code around it.
3. Add or update tests when behaviour changes. Update the docs in `apps/web/src/app/docs` when
   something people use changes.
4. Run `pnpm typecheck` and `pnpm test`.
5. Say what changed and why. Add a screenshot for anything visible.

`main` only takes pull requests whose checks pass. Changes to the database need a migration:
edit the schema, then run `pnpm db:generate`.

Code that can spend money needs extra care: keep the price estimate, `dry_run` and `max_cost_usd`
working, and never retry a paid lookup that may already have run.

## Licence

Contributions are released under the [MIT licence](LICENSE), like the rest of the project. Only
send work you have the right to share, and keep the licence notice of anything you copy in.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
