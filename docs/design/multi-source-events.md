# Multi-source event data

KCISA closes the culture portal behind the current API on 2027-02-12 and names no replacement ([notice](https://www.data.go.kr/bbs/ntc/selectNotice.do?originId=NOTICE_0000000005235)). Visitors need the same list, filters and detail pages from sources that stay available, including when one of them fails.

## Why TourAPI was dropped before

The transport failed, not TourAPI. Evidence from 2026-12-24:

- Until 2026-12-18 the Worker reached every data.go.kr API through a Cloud Run proxy whose connections had hung since 2026-12-11. Worker logs show TourAPI requests ending in HTTP 500 after 30 s. KCISA timed out on the same proxy after PR #53 replaced TourAPI.
- KCISA recovered when the Worker's proxy secret changed on 2026-12-18 at 20:41 KST. TourAPI was never tried on the new proxy.
- opendata-proxy removed its TourAPI routes the same evening. It now returns 404 for `/B551011/KorService2/`, so the Worker calls TourAPI directly.
- A throwaway probe on Workers (KIX) with a fake key reached TourAPI, the standard datasets and KOPIS over HTTPS. Each answered with its own "key not registered" error. Production later confirmed direct access: 21 of 21 TourAPI calls succeeded once the key was replaced. Before that 3 of 21 had timed out, so a direct call is retried once.

## Sources

| ID prefix | Source | Request | Refresh | Stored in KV |
|---|---|---|---|---|
| `tour-` | KTO TourAPI `KorService2` | `searchFestival2`; `detailCommon2` + `detailIntro2` | 6 h | Yes |
| `fstvl-` | National festival standard data | `tn_pubr_public_cltur_fstvl_api` | 12 h | Yes |
| `kopis-` | KOPIS | `pblprfr`; `pblprfr/{id}` + `prfplc/{id}` | 6 h | Yes |
| `event-` | National performance standard data | `tn_pubr_public_pblprfr_event_info_api` | 12 h | Yes |
| none (digits) | KCISA, until 2027-02-11 | `area2`; `detail2` | 30 min | Yes |

Constraints that shaped the adapters:

- **TourAPI.** The [KTO FAQ](https://conlab.visitkorea.or.kr/TAP/#/faq) (FAQ 9) allows storing responses on one's own server or DB for the system type "서버구축", which our application has. The ordinary type does not store them, so a new application needs the same system type. The FAQ says the Korean data can be synchronized after 03:30 KST each day, so 6 hours is fresh enough. The manual does not say whether `eventStartDate` matches the start date or an overlap. The adapter asks for one year back and filters by end date. Since 2026-01-12 the old area and category codes are empty. Region comes from `lDongRegnCd` (12 is 전남광주통합) and `lclsSystm2` EV02 marks performances. `Type3` images allow no modification, so they are never cropped or overlaid. The development quota is 1,000 calls a day.
- **Standard data.** Rows have no ID, so the ID is a hash of name, start date, venue and institution. A change to one of those changes the link. Ended events stay reachable for 30 days. Pages hold up to 1,000 rows. Result code `03` (no data) is an empty dataset on the first page and a failure on a later one. On 2026-12-24 the files held 28 current festivals of 1,384 rows and 46 current performances in the first 10,000 of 10,774. Rows longer than 180 days, start and end day both counted, are not shown. See Year-round rows below.
- **KOPIS.** A request spans at most 31 days, 100 rows and 20 calls a second. There is no total. Errors arrive as HTTP 200. The list covers today and the next 30 days. The adapter reads at most 20 pages (2,000 rows). The credit line is mandatory. Poster reuse terms are not published, so posters are shown whole.
- **KCISA.** Kept so production loses nothing before the other sources are set up.

## Flow

`lib/tourApi.ts` stays the only entry point for pages and routes. `lib/sources/*` holds one adapter per source, and `lib/snapshot.ts` keeps the last good collection.

1. Load every source at once. A fresh snapshot is served as is, an old one is served while it refreshes in the background, and one older than three times its refresh time is refreshed first for at most 4 s.
2. A failed refresh keeps the last good rows, marks them stale and waits 10 minutes before the next attempt. Every source reports `ok`, `empty`, `stale`, `pending`, `error` or `disabled`. When a page limit cut its list, `truncated` is set and the home page says that some of its events may be missing.
3. Merge duplicates, filter by region and date, order, then cut pages of 50. The page fails only when no source has data and at least one failed. A source without a single current event has no data, and a failed refresh counts as failed even when stored rows remain. A region without events is an empty list.

**Merging.** Two events merge only with the same region, start and end dates and normalized title, no conflicting edition number or trailing tag, and a matching venue. Two different trailing tags such as `[오전]` and `[오후]` conflict. A tag that names a region or the district of the event, such as `[대학로]`, and a missing tag never do. Rows of one source merge only in the standard data, which has no IDs and holds repeated submissions. Two festivals may match on the district instead. Performances may not, because one show often plays several halls of a city. The source order is TourAPI, festival data, KCISA, KOPIS, performance data. The first supplies the ID and the others fill empty fields.

**Year-round rows.** Institutions register year-round programs in the standard data as one row that spans most of the year and gives no actual dates, so the row does not tell a visitor when to go. `fstvl` and `event` rows longer than 180 days are therefore excluded. The rule requires two valid calendar dates. A partial period stays out of the schedule, but its detail link can still show the known date. On 2026-12-24 it removed 20 of the 74 current rows in these datasets (18 `event`, 2 `fstvl`). It applies before merging and never to the other sources, so the same event stays when TourAPI, KCISA or KOPIS lists it. Snapshots keep the excluded rows and the rule runs when they are read. It therefore works on snapshots collected earlier, and a link to an excluded row answers 404 even when the collection was truncated.

**Order.** Festivals precede performances, each by start date. The first page reserves room for upcoming events so that a long list of ongoing ones cannot hide them. The weekend filter reads the whole list instead of the first page. Each page carries a list version, made from the KST day, event order, merged IDs and card fields. When it changes during scrolling, the client reads the earlier pages again and keeps only events it has not shown, comparing merged IDs too. IDs of the events it drops count as well, because an event can change its source twice. When the same version lists two previously merged IDs separately, each gets its own card. The credit lines grow with every source that arrives on a later page, and the notice about a pending source follows its later state. After three restarts it shows the retry button instead of skipping events. Pressing the chosen region again loads a new first page. Unless every page so far came from that same list, the client drops the events it loaded by scrolling and reads on from the new page.

**Detail.** The ID prefix selects the source. A standard data link is answered from the snapshot. A row missing from a complete snapshot is a 404. One missing from a truncated, stale or failed collection is reported as a source failure, because that does not prove the event is gone. TourAPI, KOPIS and KCISA are asked live. If that fails, the stored list row is shown and marked as older data. Old numeric links go to KCISA only. After it closes they explain the shutdown and are never read as another source's ID.

## Rollout

No new key is needed to merge. TourAPI needs no proxy route, and without `KOPIS_API_KEY` KOPIS is off. KCISA keeps serving the current list either way. See the runbook for the setup steps.
