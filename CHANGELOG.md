# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). While the version is
0.x, a minor bump may change behaviour that clients rely on; such changes are
listed under **Changed** with what to do about them.

## [Unreleased]

## [0.4.0] - 2026-12-07

### Added

- **`update_recipe_entry`** changes a diary line that was logged from a recipe
  (saved or public): either how much of the whole recipe it is now (`portions`,
  `grams` or `percent`, worked out from the whole recipe as `log_meal` does) or
  single ingredients (a new amount in g or ml, or removed). It posts the site's
  own edit form (`/user/meal/edit`); the line keeps its id and meal and gets the
  site's label ("50%", "2 x porce"). Before this an agent had to delete the line
  and log it again.
- **`get_recipe_entry`** lists a recipe line's ingredients with the ids and
  amounts `update_recipe_entry` needs.
- **`browse_activities`** pages through the site's activity table
  (`/tabulka-aktivit`), most used first, with each activity's category and
  energy per minute for the user's weight. `search_activity` only matches names.
- **`get_streak`** gives the diary streak as the site shows it and the site's
  calendar of a month: each day near the energy goal, over it, under it or empty.
- Live checks for all four in `scripts/smoke.mjs`, including re-scaling and
  ingredient changes on lines from a saved and from a public recipe, and an
  activity from the table logged and deleted again.

### Changed

- `update_diary_entry` no longer says the site cannot change recipe lines; it
  points to `update_recipe_entry`.
- The tool list is about 67 800 characters with the four new tools; the size
  test now allows 68 000.

### Not added, and why

- **Custom foods and activities saved to the database.** The site has no private
  list for them. Its only route is a suggestion to the public database, which
  moderators review and every user then sees, so it is not made on the user's
  behalf.
- **Achievements.** The site hands them out as one-time pop-ups, which cannot be
  read back, so only the streak is offered.

### Found out

- The site does not credit an activity at the table's per-minute figure: an
  hour is logged as the hourly figure minus the resting energy (basal / 24 per
  hour). The smoke test checks this on the real account.
- For a few recipes the site answers the edit form with a server error
  (seen on a recipe whose ingredient has no unit); `update_recipe_entry` then
  refuses with advice to delete and log again.

## [0.3.0] - 2026-12-07

### Added

- **`log_recipe`**: logs a recipe from the public catalogue (`/recepty`) into the
  diary, whole or by `portions`, `grams` or `percent`, on any day (a future one
  too, for planning) and in any meal. It does what the "add to diary" button on
  a recipe page does (`/user/recipe/add`); nothing is saved to the user's
  recipes. Before this, an agent had to look every ingredient up and log it one
  by one. The line the site writes is compared with the sum of the recipe's
  ingredient rows, not with the author's headline energy, which can be a few
  percent off.
- **`save_recipe`**: copies a public recipe into the user's saved recipes
  ("Moje jídla") and returns the new `meal_id`. It refuses a second copy with
  the same title unless `allow_duplicate` is set.
- **`browse_foods`**: the food table (`/tabulka-potravin`) filtered by the range
  of one nutrient per 100 g and/or a name, most used first. `search_food` only
  matches names.
- Live checks for all three in `scripts/smoke.mjs`: a public recipe is logged
  on an empty test day and saved to the user's meals, and both are removed
  again.

### Changed

- The tool list is about 63 300 characters with the three new tools (it was
  59 100); the size test now allows 64 000 instead of 60 000.
- `get_recipe` points to `log_recipe` and `save_recipe` instead of suggesting
  to log the ingredients one by one.
- `scripts/smoke.mjs` no longer expects an energy output in the day balance,
  which is `null` by design when the account has its own energy goal.

## [0.2.1] - 2026-12-05

### Fixed

- Return null for energy output and net balance when maintenance intake is
  unavailable, while preserving the target and remaining intake.
- Include remaining intake for each day in `get_balance_range` and the number
  of logged days contributing to the output and net balance averages.

## [0.2.0] - 2026-12-05

Brings the server up to MCP revision 2026-07-28 and the TypeScript SDK v2, and
makes it behave well with Codex, Claude Code and ChatGPT as well as Claude.

### Added

- **MCP 2026-07-28.** Served through the SDK's `createMcpHandler`: stateless
  per-request `_meta`, `server/discover`, `Mcp-Method` / `Mcp-Name` headers and
  cache hints (`tools/list` and `prompts/list` may be cached for an hour).
  Clients on 2025-11-25 and earlier, which still send `initialize`, are served
  statelessly as before.
- **Client ID Metadata Documents (CIMD).** A client can use the https URL of its
  metadata document as `client_id` instead of registering; the authorization
  server metadata advertises `client_id_metadata_document_supported`. The
  document is fetched with SSRF guards: https and the default port only, every
  resolved address must be public (checked in the socket's own DNS lookup), no
  redirects, 5 kB and an overall 5 s limit. It must name itself and be a public
  client. Concurrent lookups share one fetch, a refused document is not fetched
  again for a minute, and a known client keeps working through a short outage
  of its host (but not after its document stops validating).
- `structuredContent` on every tool result (the same JSON stays in the text
  block for clients that read only that).
- `get_diary_range` takes `detail: "brief" | "full"`.
- Every request to kaloricketabulky.cz has a 20 s time limit. A read-only tool
  stops its requests when the client cancels the call or disconnects; a write is
  never abandoned half-way, and after a timeout its error says the change may
  have landed and should be checked.
- RFC 9207 `iss` on the authorization response, `Content-Security-Policy`
  (`frame-ancestors 'none'`) and `X-Frame-Options` on the consent page,
  `GET /healthz` reports the version.
- CORS (with preflight) on `/token`, `/register` and `/revoke` for
  browser-hosted clients such as the MCP Inspector.
- A body that is not valid JSON gets a JSON-RPC parse error instead of an HTML
  error page.
- `CHANGELOG.md`, and README instructions for connecting Claude Code and Codex.

### Changed

- **Tools merged, 59 → 54.** Pairs that did the same thing in two directions,
  or the same read from two lists, are now one tool with a parameter. Only
  tools of the same kind were merged, so every tool is still either read-only
  or a write. Anything that calls the old names (the server's own prompts
  are updated) must switch:

  | Removed | Use instead |
  |---|---|
  | `add_favorite_food`, `remove_favorite_food` | `set_favorite_food` with `favorite: true` / `false` |
  | `add_favorite_activity`, `remove_favorite_activity` | `set_favorite_activity` with `favorite: true` / `false` |
  | `list_favorite_foods`, `list_common_foods` | `list_my_foods` with `source: "favorites"` (default) / `"frequent"`; `query` works for both |
  | `list_favorite_activities`, `list_common_activities` | `list_my_activities` with `source: "favorites"` (default) / `"frequent"` |
  | `get_day_template` | `list_day_templates` with `template_id` |

  Results changed with them: `list_my_foods` returns `source` and `total`
  (was `total_favorites`), and `list_my_activities` returns its list as
  `activities` (was `favorites`).
- The `log_favorite` prompt looks in the frequently logged foods too before
  falling back to `search_food`.
- **All tools carry all four annotations** (`readOnlyHint`,
  `destructiveHint`, `idempotentHint`, `openWorldHint`). The five most used
  read tools (`search_food`, `get_food_portions`, `get_food_nutrition`,
  `list_my_meals`, `get_day_summary`) had none, so clients treated them as
  writes and asked for approval on every food search. `openWorldHint` is now
  `false` throughout: every tool works on one private account.
- **`get_diary_range` returns brief entries by default** (title, quantity,
  energy, protein, carbohydrate, fat). Pass `detail: "full"` for every nutrient,
  as before. A 14-day range in full detail could exceed the 25 000-token tool
  output limit of Claude Code.
- Tool results are compact JSON instead of indented JSON, about a quarter fewer
  tokens per call.
- Date parameters publish the `dd.MM.yyyy` pattern in their JSON Schema, so a
  wrong format is refused before the tool runs and the client sees the format
  up front.
- Range tools (`get_diary_range`, `get_balance_range`, `get_nutrient_ranking`,
  `export_diary_csv`) fetch four days at a time instead of one; a timeout or a
  lost login stops the whole range.
- Shorter server instructions and tool descriptions (`update_goals`,
  `log_meal`, `log_custom_food`, `get_goal_analysis`). With the merges the tool
  list is about 59 000 characters instead of 64 000 (not counting the SDK's
  `$schema` line per tool), and a test keeps it under 60 000.
- Server info reports `title` and `websiteUrl`; its version follows `package.json`.
- **TypeScript SDK v1 → v2**: `@modelcontextprotocol/sdk` is replaced by
  `@modelcontextprotocol/server`, `/express`, `/node` (and `/client` for tests).
  Input schemas are `z.object(...)`; Zod is now `^4.6.7`.
- **Own OAuth authorization server.** SDK v2 moved the v1 authorization-server
  helpers into a frozen, deprecated package, so `src/auth/router.ts` now
  implements the endpoints itself, with the same behaviour plus CIMD.
- **Tokens and DCR client secrets are stored as SHA-256 hashes** in
  `oauth-state.json`. An existing state file is migrated on first start and
  tokens issued before keep working; no reconnect is needed. (Rolling back to
  0.1.0 afterwards means reconnecting, since 0.1.0 cannot read the hashes.)
- Wrong passwords on the consent page are limited to 10 per 15 minutes per IP
  (on top of the 100 requests per 15 minutes on `/authorize`).
- Dynamic client registration is capped at 50 stored clients; the oldest
  without a live token go first.
- The consent page names the host it will redirect to, and says whether the
  client's name is self-declared (DCR) or published by a domain (CIMD).

### Fixed

- Token revocation only revokes a token of the client that asks (RFC 7009).
- A refresh may narrow its scopes but no longer silently ignores a request to
  widen them; it is refused, and a refresh request with a bad scope or resource
  no longer spends the refresh token.
- A token request must repeat the `redirect_uri` its authorization request
  named (RFC 6749 §4.1.3).
- A login to kaloricketabulky.cz that times out says so, instead of a message
  about a change that may have landed; parallel day reads no longer start extra
  logins when the session expires mid-range.
- Updated transitive dependencies with known vulnerabilities (`body-parser`,
  `proxy-addr`, `qs`, `zod`).

### Deprecated

- Dynamic Client Registration (`POST /register`), following the 2026-07-28
  revision. It keeps working for clients that have not moved to CIMD.

## [0.1.0] - 2026-11-24

First release: a self-hosted remote MCP server (Streamable HTTP, OAuth 2.1 with
dynamic client registration) for the kaloricketabulky.cz diary, with 59 tools
and 3 prompts for searching and logging food, recipes, activities, notes,
weight, goals, statistics, measurements and day templates.

[Unreleased]: https://github.com/ochodnicky/kt-mcp/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/ochodnicky/kt-mcp/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/ochodnicky/kt-mcp/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/ochodnicky/kt-mcp/releases/tag/v0.1.0
