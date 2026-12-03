# TikTok analytics (Display API)

Free. Gives the studio your TikTok follower total and each video's views, likes, comments and shares.
TikTok does not report average watch time or reach through this API, so those stay empty for TikTok.

## 1. Create the TikTok developer app (you do this part)

1. Go to https://developers.tiktok.com, log in with the TikTok account that posts the reels, and **Manage apps > Connect an app** (accept the developer terms).
2. Name it (for example "Pocket Engineer Analytics"), pick a category, and give it an icon and a short description.
3. In the app's **Add products** section add **Login Kit** and **Display API**.
4. Under **Platforms** tick **Web**. Under **Login Kit > Redirect URI > Web** add exactly: `https://dell-eight.github.io/pocket-engineer-callback/` (a static page, repo dell-eight/pocket-engineer-callback, that only shows the code)
5. Under **Scopes** make sure these three are on: `user.info.basic`, `user.info.stats`, `video.list`.
6. **Sandbox first:** TikTok lets an unapproved app run in *Sandbox*. Create a sandbox, and under **Target users** add your own TikTok account.
   An app in the sandbox works for those target users without going through app review. To read your account in a sandbox you do not need a website or privacy policy URL
   (the app page may still ask for them to submit for review later, which you only need for other people's accounts).
7. Copy the **Client key** and **Client secret** from the app page.

## 2. Connect (once)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-tiktok-analytics.ps1
```

Paste the client key and secret (the secret is hidden), press **Authorize** in the TikTok page that opens, copy the code the return page shows, paste it into the script, and it writes
`PE_TIKTOK_CLIENT_KEY`, `PE_TIKTOK_CLIENT_SECRET` and `PE_TIKTOK_REFRESH_TOKEN` into `.env` (backup: `.env.bak-tiktok`).
Restart the dev server and press **Sync platforms** on the Analytics page.

Access tokens last a day and the studio refreshes them on every sync. The refresh token lasts a year; if a sync ever says to reconnect, run the script again.

## How posts are matched

The link saved under Publishing > "I posted it" matches the video's share link. Otherwise the video's title must appear in the TikTok caption.
Unmatched videos are skipped.

While the app is in the sandbox, use the **sandbox** client key and secret (shown in the sandbox's Credentials), not the production pair.
