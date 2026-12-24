# KCISA festival migration

Superseded by [multi-source-events.md](multi-source-events.md). KCISA is now one of several sources and ends on 2027-02-12.

Visitors need current festivals by region, weekend filtering and a working detail page even when the former provider is unavailable.

1. Keep the server boundary in `lib/tourApi.ts`. Request KCISA area2 (serviceTp B, start-date order) through either configured transport. Parse XML after checking HTTP and result status. Map seq to the existing contentid and use short Korean sido labels.
2. Split active and upcoming records from the same paginated result. Fetch detail2 by seq once, using its image, dates, place, contact and fee. Show a retry link if the list fails.
3. Exercise error envelopes, empty and singleton items, regional queries and pagination in tests. Verify real data with Workers preview.
