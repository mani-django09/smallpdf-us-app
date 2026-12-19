# Launch pack (2026-12-06): Show HN + Product Hunt relaunch + Chrome Web Store

Facts re-checked on the live site 2026-12-06: 27 tools (llms.txt), 14 languages (hreflang list: en ja de fr es it id pt-BR vi hi ar tr ru pl), free plan 5 conversions a day, files deleted about 1 hour after processing, independent of smallpdf.com.

## Suggested order and timing
Today is Sunday 2026-12-06. HN and Product Hunt both do best on Tue to Thu.

| Day | What | Time |
|---|---|---|
| Mon 12-07 | Upload extension zip to Chrome Web Store (review takes 1 to 3 days, sometimes longer) | any time |
| Tue 12-08 | Show HN | 14:30 UTC = 8:00 PM IST. Stay online 2 to 3 hours. |
| Wed 12-09 or Thu 12-10 | Product Hunt relaunch | Goes live 12:01 AM PT = 1:31 PM IST. Schedule it a few days ahead. |

Do not post HN and Product Hunt on the same day: you cannot answer both.

## 1. Show HN
File: show-hn-2026-11-26.md (title, URL https://smallpdf.us/compress-pdf/, first comment). Still accurate.
- Needs the owner's Hacker News login (Claude cannot type passwords). Log in at news.ycombinator.com, then ask Claude to fill https://news.ycombinator.com/submit and post the first comment, or paste it yourself.
- New accounts with no karma sometimes get a post auto-flagged. If the HN account is brand new, comment on a few threads first.
- Never ask anyone to upvote.

## 2. Product Hunt relaunch (product page already exists: producthunt.com/products/smallpdf-us)
Start: producthunt.com/posts/new, pick "SmallPDF.us" in "Launching again?" (list shows only 10 products; scroll inside the list or paste the product link).

Name: SmallPDF.us
Tagline (max 60): Compress a PDF to an exact size, like "under 200 KB"
(58 chars)

Description (max 260):
Pick a target like 100 KB or 200 KB and get the best-quality PDF that fits. Plus 26 more PDF and image tools (merge, split, OCR, redact, convert to Word, Excel, JPG), 14 languages, a Chrome extension. Free plan, no signup. Independent, not Smallpdf.com.

Topics: Productivity, PDF Editor, Chrome Extensions
Pricing: Free with paid plans
Links: https://smallpdf.us/compress-pdf/ (website), Chrome Web Store link once approved

What changed since the 2025 launch (put this in the first maker comment):
Hi Product Hunt, I'm the maker. When I first launched this a year ago it was a basic converter. Since then the big change is the compressor: job portals and government forms in India say "PDF under 200 KB", and low / medium / high never gets you there, so you choose the target size and it finds the best quality that fits (within about 1.5% of the target). It also now has 27 tools in 14 languages and a Chrome extension that sends the PDF you are looking at straight to a tool. Honest notes: files are processed on my server and deleted about an hour later, the free plan is 5 conversions a day, and there are ads. It is an independent site, not affiliated with Smallpdf.com. I would love feedback on the target-size compressor.

Gallery (PH wants 1270x760): reuse extension/store-screenshots/ (1280x800) or take fresh screenshots of /compress-pdf/ with the size picker. First image should show the 100 KB / 200 KB choice.

## 3. Chrome Web Store (owner uploads by hand, Claude is blocked on that site)
Rebuilt today: smallpdf-extension-v1.1.0.zip (repo root). Changes since the previous zip: the toolbar now opens tools in Arabic, Turkish, Russian and Polish too (13 languages + English); listing text updated and em dashes removed.
Steps:
1. https://chrome.google.com/webstore/devconsole , open the existing item (id kchomiinjaggainhmkakdagceknihkpk).
2. Package > Upload new package > pick smallpdf-extension-v1.1.0.zip.
3. Store listing: paste text from extension/STORE_LISTING.md (name, summary, detailed description, "What's new").
4. Upload screenshots from extension/store-screenshots/ in the order given in STORE_LISTING.md.
5. Privacy tab: paste the single-purpose and permission justifications from STORE_LISTING.md. Privacy policy URL: https://smallpdf.us/extension-privacy
6. Submit for review.
After approval: nothing to change in the site (CHROME_WEBSTORE_URL is already set to the same item id).
