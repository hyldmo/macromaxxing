# Macromaxxing listing package

This folder holds the repository listing artifacts for the OpenAI plugin
directory. The live MCP server already shipped in PR #244 (tool titles,
`openWorldHint`, widget CSP, `outputSchema`, domain challenge endpoint).
What remained was the submission package itself. It lives here so the
package can be reviewed and rebuilt from the repo.

## Sources

Requirements checked against the current OpenAI docs:

- Package format and manifest fields:
  https://developers.openai.com/plugins/build/plugins
- Submission flow, review cases, and manifest metadata import:
  https://developers.openai.com/plugins/deploy/submission
- Remote MCP review requirements, including annotation meanings:
  https://developers.openai.com/plugins/deploy/app-review
- Final submission limits and error codes:
  https://developers.openai.com/plugins/deploy/submission-errors

The ZIP format is current. The submission page says to submit the package
as a ZIP, with `plugin.json` at the ZIP root for the Agent Plugins
(portable) format, and `mcp.json` beside it. A `.codex-plugin/plugin.json`
compatibility manifest also works. This package uses the portable format.
Older material that referenced a different archive layout is not used.

## Contents

- `openai/plugin.json`: portable manifest. Listing text, URLs, starter
  prompts, brand colors, icons, the five positive and three negative
  review cases, and release notes sit under `extensions.com.openai`.
- `openai/mcp.json`: the one remote MCP server,
  `https://macromaxxing.com/api/mcp`, with OAuth and Dynamic Client
  Registration against Clerk (`https://clerk.macromaxxing.com`). Scopes
  match `MCP_OAUTH_SCOPES` in `workers/functions/lib/mcp-oauth.ts`, and
  the endpoints match the live `/.well-known/oauth-authorization-server`
  document. No client secret belongs in the ZIP. Enter one in the
  dashboard only if the provider requires it.
- `openai/assets/logo.png` and `openai/assets/icon.png`: 512 by 512 PNGs
  rasterized from `public/favicon.svg` with sharp.
- `openai/skills/get-started/SKILL.md`: the onboarding skill. A public
  submission ZIP needs at least one skill or an approved local MCP server,
  so a remote-only package with no skill can fail package checks.
- `annotation-justifications.json`: one justification per MCP tool for the
  `readOnlyHint`, `destructiveHint`, and `openWorldHint` values the server
  advertises. Generated from the current registry (96 tools at the time of
  writing) by `workers/functions/lib/generate-listing-annotations.ts`. Regenerate after
  any registry change:

  ```bash
  ./node_modules/.bin/vite-node workers/functions/lib/generate-listing-annotations.ts
  ```

  `workers/functions/lib/listing.test.ts` compares this file against
  `extractMcpTools(appRouter)` and checks the manifest limits, icon
  dimensions, OAuth settings, and review case tool names.

## Build the ZIP

Run from the repository root:

```bash
cd listing/openai
zip -r ../../macromaxxing-plugin.zip plugin.json mcp.json assets skills
```

Upload `macromaxxing-plugin.zip` at https://platform.openai.com/plugins.
The ZIP root must hold `plugin.json` directly. Do not zip the `openai`
folder itself, and do not add sibling files at the ZIP root.

## Steps that stay outside this repo

These need the OpenAI dashboard or a person, so they are not in the ZIP:

- Verified developer or business identity, and Apps Management Write for
  non-owner submitters.
- Reviewer credentials for a demo account with sample data. Enter them in
  Review details in the dashboard. Sign-in must work with no MFA, email or
  SMS codes, magic links, or private-network access.
- A reviewer-accessible demo recording URL. The manifest omits
  `demo_recording_url` until a recording exists.
- Domain verification: host the exact token from the portal as plain text
  at `https://macromaxxing.com/.well-known/openai-apps-challenge`
  (`OPENAI_APPS_CHALLENGE` env var, see README.md).
- Run each review case in ChatGPT with the demo account before submitting,
  then Scan Tools and resolve any automated findings. If a scan flags an
  annotation, fix the server value and regenerate the justifications
  instead of arguing with text. Justifications do not override the
  advertised hints.
- Country availability and translations: omitted here, so dashboard
  defaults apply. Set them in the dashboard or under
  `extensions.com.openai.publication` if needed.
