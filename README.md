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

## What's different

This fork is for people who cook from what they have. It keeps track of the food in your pantry, fridge and freezer, including how much there is and when it expires. It can show you the recipes you can make right now, and it helps you use up what is about to go bad.

It also plans meals further than Tandoor does. If a dinner needs a sauce that is its own recipe, you can plan the sauce too, and the meal plan warns you when something is missing and lets you fix it on the spot. You can send a whole week to the shopping list in one go, and items you already have start unticked.

Recipes can have more than one photo, and you can choose several photos when you import from a web page. Searching, sorting and the home page are easier to adjust, and doing the same thing to many recipes at once (add to the meal plan, put in a book, export, delete) works from the search page. The app is also easier to use on a phone.

Everything else, such as saving, scaling and sharing recipes, importing from websites and other apps, and cookbooks, works as it does in Tandoor.

## Install

```
docker pull smilerz/recipes:latest
```

Pin a dated tag (for example `2026.12.25`) to be able to roll back. Set it up with Docker and PostgreSQL as described in
[docs/install/docker.md](docs/install/docker.md), but use `smilerz/recipes` where that page and its compose files say `vabene1111/recipes`. The
other guides in [docs/install](docs/install) are the original project's and have not been checked against this fork.

The fork adds database migrations of its own. Back up your database before pointing an existing installation at it. An upstream image may not
work against the migrated database afterwards.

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
