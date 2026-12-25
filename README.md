<h1 align="center">
  <a href="https://github.com/smilerz/recipes"><img src="docs/logo_color.svg" height="160px" width="160px"></a>
  <br>
  Tandoor Recipes
</h1>

<p align="center">
<a href="https://github.com/smilerz/recipes/actions" target="_blank" rel="noopener noreferrer"><img src="https://github.com/smilerz/recipes/workflows/Continuous%20Integration/badge.svg?branch=preview" ></a>
<a href="https://hub.docker.com/r/smilerz/recipes" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/docker/pulls/smilerz/recipes" ></a>
<a href="https://codecov.io/gh/smilerz/recipes" target="_blank" rel="noopener noreferrer"><img src="https://codecov.io/gh/smilerz/recipes/branch/preview/graph/badge.svg" ></a>
</p>

A self-hosted recipe manager with a meal plan, shopping lists and a pantry. This is a fork of
[Tandoor Recipes](https://github.com/TandoorRecipes/recipes), maintained separately from the original project. It publishes its own
image, [`smilerz/recipes`](https://hub.docker.com/r/smilerz/recipes), and the default branch is `preview`.

The recipe features are Tandoor's: a collection you can search, scale, print and share, import from websites and from other recipe
managers, and group into cookbooks.

## What the fork adds

### Pantry

Stock is kept per location you name (a shelf, the fridge, the freezer) in lots with an amount and an expiry date. A lot shows red once it
has expired and amber when it expires within 5 days. Lots can be added, used and moved, and the recipe list can show only what you can
make right now.

### Meal plan

A recipe that uses another recipe can plan the sub-recipe as its own entry. A dish with an unplanned sub-recipe, or a food you are out of,
gets a warning, and you plan or buy the missing piece from the warning itself. A range of days goes to the shopping list in one review. On
a phone the plan is a day list instead of a calendar grid.

### Interface

Every list has the same paging bar (first, previous, the range and total, next, last). Dialogs and editors keep their title and buttons
in view while the content scrolls; on a phone they collapse while you scroll down and come back as you scroll up. A dialog with unsaved
input asks before it closes.

Other changes: API tokens have a name and can be rotated, a calendar-feed or bookmarklet link can be replaced while the old one keeps
working for a number of days you choose (up to 30), and a space admin can create a user with a username and password.

## Install

```
docker pull smilerz/recipes:latest
```

`latest` and `preview` are the same build, from the newest commit on `preview`. Every build also gets a date tag (`2026.12.25`, with a
`.1` for a second one that day) and a `latest-<commit>` tag, which are what to pin or roll back to.

Set it up with Docker and PostgreSQL as described in [docs/install/docker.md](docs/install/docker.md). That page and the compose files next
to it still name the original image, `vabene1111/recipes`; use `smilerz/recipes` instead. The other guides in
[docs/install](docs/install) (Kubernetes, Home Assistant, manual) are the original project's and have not been checked against this fork.

The fork adds database migrations of its own. Back up your database before pointing an existing installation at it, and an upstream
image may not work against the migrated database afterwards.

## Documentation

The documentation at [docs.tandoor.dev](https://docs.tandoor.dev/) is the original project's. It covers the parts shared with upstream and says
nothing about the features listed above.

## Reporting problems

Open an [issue in this repository](https://github.com/smilerz/recipes/issues). For questions about the original project there is its
[community forum](https://community.tandoor.dev) and [Discord](https://discord.gg/RhzBrfWgtp).

## License and credit

Tandoor Recipes was created by [vabene1111](https://github.com/vabene1111) and its contributors. The maintainer of the original project
takes [sponsorships](https://github.com/sponsors/vabene1111). This fork keeps its license: the
[GNU AGPL v3](https://www.gnu.org/licenses/agpl-3.0.html) with the [Commons Clause](https://commonsclause.com/), see [LICENSE.md](LICENSE.md).
The Commons Clause forbids selling the software, which includes charging for hosting it.
