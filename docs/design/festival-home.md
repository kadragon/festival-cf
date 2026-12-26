# Weekend discovery

Visitors can scan festival posters, compare dates across a region and share a
filtered schedule. They can open a permanent detail URL with complete event
information and source links.

1. Filter the merged regional snapshot before pagination. Use one KST day,
   inclusive overlaps and the same query rules on the page and its feed.
   Anchor the shared browser clock to the server timestamp at hydration.
   Advance it by elapsed time so fast and slow devices agree on midnight.
   Keep the unfiltered API available. Count all days by region and kind.
2. Pick up to three weekend festivals with images, independent of the list
   date and kind. Prefer those still open on Sunday. Fill any remaining
   positions with Saturday endings. Sort by earliest end within each set.
   Align the desktop rail with the headline and filters. Give each lead
   equal space with a compact portrait on the left and event details on
   the right. Stack details below the art when three leads share a tablet
   screen. On mobile, put the details below each swipeable portrait and
   leave the next slide in view. Keep whole images unobscured.
3. Show four events per nonempty group initially (two desktop rows). Each
   group button fetches up to 20 more in that group. Keep independent
   offsets and retries, but share duplicate detection, notices and credits.
   Totals and the calendar count the complete filtered snapshot. Reclassify
   loaded events locally at midnight and refresh before using new offsets.
   Include the KST day in the list version. If a request spans midnight,
   replay the group from page one with the shared ID check, even when the
   regional order has not changed.
   Each grouped response carries the complete filtered calendar. When
   the snapshot changes, update the counts and let readers check other
   nonempty groups from page one, even if they were empty or exhausted.
   Keep expanded rows and source credits while filtering out repeated IDs.
   Within one list, a previously superseded version cannot withdraw a new
   group. If workers disagree, pause after bounded retries and let the
   reader retry the group or refresh the entire list.
4. Keep the sticky controls and detail order (image, status, title, facts,
   actions and overview). Verify independent expansion, retry and KST
   rollover. Check that the first group and at least the start of its first
   event appear above the fold at 1280 × 1000 and 390 × 844.
