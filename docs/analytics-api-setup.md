# Analytics from Facebook and Instagram (Meta Graph API)

Free. Sync everything pulls views, likes, comments, shares and reach for your posted reels once these three keys are in `.env`.
Without them the step is skipped (not an error).

```
PE_META_PAGE_ID=
PE_META_PAGE_TOKEN=
PE_META_IG_USER_ID=
```

## Get the keys (about 15 minutes, you do this part)

1. Instagram must be a **Business or Creator** account, linked to your Facebook Page (Instagram app > Settings > Account type, then Page link).
2. Go to https://developers.facebook.com/apps, **Create app** > type **Business**. No review is needed while you only read your own account.
3. Open https://developers.facebook.com/tools/explorer, pick your app, then **Get User Access Token** with these permissions:
   `pages_show_list`, `pages_read_engagement`, `read_insights`, `instagram_basic`, `instagram_manage_insights`.
4. In the Explorer run `GET me/accounts`. The result lists your Page: copy its `id` (that is `PE_META_PAGE_ID`) and its `access_token`.
5. That Page token is short-lived. Make it long-lived: Explorer > **Access Token Debugger** > **Extend Access Token** on the *user* token first,
   then run `GET me/accounts` again with it. A Page token made from a long-lived user token does not expire. Put it in `PE_META_PAGE_TOKEN`.
6. Run `GET {page-id}?fields=instagram_business_account`. Its `instagram_business_account.id` is `PE_META_IG_USER_ID`.
7. Restart the dev server and click **Sync everything**.

## How posts are matched to videos

1. The link you saved when you marked a video posted (Publishing > "I posted it") matches the post's permalink.
2. Otherwise the video's title must appear in the post's caption.

Posts that match neither are counted as "unmatched" and skipped. TikTok is set up in `docs/tiktok-analytics-setup.md` and YouTube Shorts in `docs/youtube-analytics-setup.md`.
