# Xenon
**Raycast for GitHub in the web, also Twitter for developers: a scrollable feed for discovering repos, fast navigation, rich repo browsing, and keyboard-driven workflows.**

---

Features

- Trending repositories discovery
- Profile pages with activity and repositories
- Repository explorer with file tree, previews, and edits
- Command palette with slash commands and quick actions
- Keyboard shortcuts for repo actions and tabs
- Opt-in Vim navigation with scrolling, history, search, and link hints
- Context menus for links, inputs, and media

Vim navigation

Choose **Enable Vim mode** or **Disable Vim mode** in the command palette, or use the **Vim mode** switch in Settings. Vim shortcuts are listed in the command palette's **Keyboard shortcuts** option; `?` also opens Vim help. The preference is saved in this browser; it is off by default. Scrolling moves the viewport smoothly, except when reduced motion is requested. Shortcuts pause in inputs, editable content, dialogs, and menus.

| Keys | Action |
| --- | --- |
| `h` / `H`, `l` / `L` | Back / forward (forward only when available) |
| `j` / `J`, `k` / `K` | Scroll down / up |
| `gg`, `G` | Top / bottom |
| `Ctrl+d`, `Ctrl+u` | Down / up half a screen |
| `/` | Open repository and user search |
| `f` | Show hints on visible links; type a hint to follow it |
| `y` | Copy the current URL |
| `Esc` | Leave search, dismiss a menu, or cancel hints |
| `?` | Show keybindings and the Vim mode toggle |

In Vim mode, `f` takes priority over the repository fork shortcut. Other repository shortcuts remain available outside link-hint mode.

Tech stack

- Next.js 16 (App Router, Turbopack)
- React 19
- Tailwind CSS + shadcn/ui
- GitHub OAuth with encrypted first-party session cookies
- cmdk, react-markdown

Getting started

1. Install dependencies: `bun install`
2. Create `.env` from `.env.example`
3. Start dev server: `bun dev`

Portless

- This app supports `portless` for stable local URLs such as `https://xenon.localhost`.
- Run `portless` from the repo root to use the project config in `portless.json`.
- When using `portless`, set `NEXTAUTH_URL=https://xenon.localhost` in your local `.env`.
- Next.js dev requests from `xenon.localhost` and `*.xenon.localhost` are explicitly allowed in `next.config.mjs`.
- On Arch Linux, `portless` `0.11.0` may fail while trusting its local CA with `update-ca-trust`. The proxy can still start, but browsers may show a certificate warning until the CA is installed correctly.
- Workaround on Arch: copy the generated CA into `/etc/ca-certificates/trust-source/anchors/` and then run `sudo trust extract-compat`.
- Temporary workaround: run plain Next with `bun dev`, or use `portless proxy start --port 1355 --https` if you want to avoid binding port `443`.

Environment variables

- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET`
- `NEXTAUTH_SECRET`
- `NEXTAUTH_URL`
- `NEXT_PUBLIC_SITE_URL`

Scripts

- `bun dev` runs the dev server
- `bun run build` builds the app
- `bun run start` starts the production server
- `bun run lint` runs ESLint
- `bun run typecheck` runs TypeScript
- `bun run test` runs the Vitest suite

Notes

- Add `http://localhost:3000/api/auth/github/callback` as the GitHub OAuth callback URL for local development.
- If you use `portless`, also add `https://xenon.localhost/api/auth/github/callback` as a GitHub OAuth callback URL.

GitLab.com

- Set `GITLAB_CLIENT_ID` and `GITLAB_CLIENT_SECRET` in your server environment.
- Create a confidential OAuth application at https://gitlab.com/-/user_settings/applications.
- Enable the `read_api` and `api` scopes in the OAuth application. Xenon uses authorization code flow with PKCE.
- Normal sign-in requests `read_api`. Starring or forking prompts you to sign in again and authorize the broader `api` scope, which grants GitLab API read/write access.
- Register `http://localhost:3000/api/auth/gitlab/callback` for local development.
- For Portless, register `https://xenon.localhost/api/auth/gitlab/callback` instead.
- For production, register your public origin followed by `/api/auth/gitlab/callback`.
- Select **Continue with GitLab.com** on the home page.
- GitLab sessions open `/gitlab`, with project lists and read-only file previews, including README source.
- Each login replaces the active account. Sign out before switching providers.
- Sessions expire with the GitLab access token. Sign in again after expiry. Automatic refresh is not implemented.
- Self-hosted GitLab instances are not included.
