# YouTube Shorts analytics

Two free parts. Part 1 (API key) is enough to get going; part 2 (sign-in) adds the owner-only numbers.

| | Gives | Needs |
|---|---|---|
| **1. Data API v3** | subscriber total, each Short's views, likes, comments | an API key |
| **2. Analytics API** (optional) | shares, average watch time, average % viewed (retention) | a one-time Google sign-in |

Reach / impressions are not offered by either YouTube API, so Reach stays empty for YouTube.
Only **public** videos have public numbers, so a Short shows up after it goes live, not while it is scheduled.

## Part 1: Data API (API key)

```
PE_YOUTUBE_API_KEY=
PE_YOUTUBE_CHANNEL_ID=
```

Without them the step is skipped (not an error).

Get the keys (about 5 minutes, you do this part):

1. Go to https://console.cloud.google.com, create a project (or pick one), and open **APIs & Services > Library**. Search **YouTube Data API v3** and click **Enable**.
2. **APIs & Services > Credentials > Create credentials > API key**. Copy it into `PE_YOUTUBE_API_KEY`.
   Then **Edit API key > API restrictions > Restrict key > YouTube Data API v3** so the key can do nothing else.
3. The channel id (starts with `UC`): sign in to YouTube Studio as the Pocket Engineer channel, **Settings > Channel > Advanced settings**, copy **Channel ID** into `PE_YOUTUBE_CHANNEL_ID`.
   The Pocket Engineer channel is `@PocketEngineerStudio`; its Studio URL contains `UCsqzK1KdCrGz7ozo_ahxT8Q`. Check it against what Studio shows before using it.
4. Restart the dev server and press **Sync platforms** on the Analytics page, then open the **YouTube** tab.

## Part 2: Analytics API (shares, watch time, retention)

```
PE_YOUTUBE_CLIENT_ID=
PE_YOUTUBE_CLIENT_SECRET=
PE_YOUTUBE_REFRESH_TOKEN=
```

The script writes all three. You do this part once:

1. In the same Google Cloud project, **APIs & Services > Library**, enable **YouTube Analytics API**.
2. **OAuth consent screen** (Google Auth platform): User type **External**, fill the app name and your email. Add the scope `.../auth/yt-analytics.readonly`.
   Then press **Publish app** so it is **In production**. If it stays in *Testing*, Google ends the sign-in after 7 days. Unverified is fine for your own channel (Google shows a warning screen once: **Advanced > Go to the app**).
3. **Credentials > Create credentials > OAuth client ID**, type **Desktop app**. Copy the Client ID and Client secret.
4. Run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\setup-youtube-analytics.ps1
   ```

   Paste the client ID and secret (the secret is hidden). A browser opens: sign in with the account that owns the Pocket Engineer channel (choose the Pocket Engineer channel if asked) and press **Allow**. The script tests it on the last 28 days and writes the three values into `.env` (backup: `.env.bak-youtube`).
5. Restart the dev server and press **Sync platforms**.

If Part 2 fails, Part 1's numbers are still saved and the sync says that watch time and shares failed. Google's analytics numbers can lag the live counts by a day or two. If a sync ever asks you to reconnect, run the script again.

## How posts are matched to videos

1. The link saved under Publishing > "I posted it" (a `youtube.com/shorts/...`, `youtu.be/...` or `watch?v=...` link all count as the same video).
2. Otherwise the video's title must appear in the Short's title or description.

Shorts that match neither are counted as "unmatched" and skipped. Videos longer than 3 minutes are ignored.

## Limits

- Each sync uses about 5 to 10 quota units of the free 10,000 a day.
- Only the newest 250 uploads are read, and the Analytics report covers the channel's top 200 videos by views.
- Never commit `.env`.
