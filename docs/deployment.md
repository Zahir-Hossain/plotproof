# Deployment

PlotProof is a static site: `npm run build` writes everything to `dist/`, and any static host can serve it. There is no server and no secret to configure.

## Why the GitHub Pages workflow failed

The first runs of "Deploy demo to GitHub Pages" failed at `actions/configure-pages` because the repository is private and Pages is not enabled for it. The build itself succeeded. On a free personal account GitHub Pages is only available for public repositories; GitHub Pro, Team and Enterprise Cloud allow Pages from private repositories ([GitHub's plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans)). Even then, the published site is public to anyone with the URL: keeping the *site* private requires an organization on GitHub Enterprise Cloud ([Pages visibility](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site)).

The workflow now runs only when started by hand, so it no longer fails on every push.

## Options while the repository stays private

| Option | Who can see the demo | Cost | Setup |
|---|---|---|---|
| A. claude.ai hosted preview (already live) | Only you, until you share it from claude.ai | Free | None. Republished from `npm run build:demo`. |
| B. Cloudflare Pages connected to the private repository | Anyone with the `*.pages.dev` link (not indexed unless linked) | Free plan: 500 builds a month ([limits](https://developers.cloudflare.com/pages/platform/limits)) | About 5 minutes, once, by you |
| C. GitHub Pro, then GitHub Pages from the private repository | Anyone with the link | Paid monthly | Enable Pages, run the workflow |
| D. At release: make the repository public, enable Pages | Everyone | Free | Two settings and one workflow change |

The source code stays private in every option. In B, C and D the built application (minified JavaScript) is public, which is fine for an open source project.

**Recommendation:** use A for your own review now. Use B when you want three to five test users to try it before the public release. Move to D at release.

## Option B step by step (Cloudflare Pages)

1. Sign in at dash.cloudflare.com (a free account is enough).
2. Go to **Workers & Pages**, then **Create**, then the **Pages** tab, then **Connect to Git**.
3. Authorize the Cloudflare GitHub app. When GitHub asks which repositories, choose **Only select repositories** and pick `Zahir-Hossain/plotproof`.
4. Build settings:
   - Framework preset: **None** (or Vite)
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable: `NODE_VERSION` = `22`
5. **Save and Deploy.** Each push to `main` then rebuilds the site; pull requests get their own preview URLs.

`npm run build` includes the type check, so a commit that does not type check will not deploy.

If you later want only invited people to open the demo, Cloudflare Access can put a sign in screen in front of a Pages project. Its current free tier has not been checked here.

## Option D at release (GitHub Pages)

1. Repository **Settings > General > Danger Zone > Change visibility** to Public.
2. **Settings > Pages > Build and deployment > Source:** GitHub Actions.
3. In `.github/workflows/pages.yml`, add `push: branches: [main]` under `on:` (the comment at the top of the file says where).
4. Push, or run the workflow once from the Actions tab. The site appears at `https://zahir-hossain.github.io/plotproof/`. Asset paths are relative (`base: './'` in `vite.config.ts`), so no path change is needed.
