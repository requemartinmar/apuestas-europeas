# FootyStats secondary statistics source

This integration is deliberately separate from the official-source match/event importers.

## Behaviour and safety

- Official competition sources remain primary.
- FootyStats is only a secondary source for match-level team statistics.
- Existing non-null values in `estadisticas_partido` are never overwritten.
- This function does not create matches, scores, goals, player events, assists, cards events, or lineups.
- It does not scrape FootyStats HTML. It uses the documented JSON API.
- It stores the raw FootyStats match object only when there is no existing raw payload.
- Match linking requires a unique home-team + away-team + calendar-date match. Ambiguous/unmatched rows are skipped and counted.
- The API has no live/in-play data. FootyStats says post-match statistics are usually available within around 20 minutes; coverage differs by competition.

## Required Supabase secrets

Set these using the Supabase project's secret-management workflow (never commit them):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SYNC_FUNCTION_SECRET`
- `FOOTYSTATS_API_KEY`

## Request

POST to `/functions/v1/sync-footystats-stats` with header `x-sync-secret` and JSON:

```json
{
  "season_ids": [12345],
  "from": "2026-07-01",
  "to": "2027-06-30"
}
```

Season IDs must first be obtained from FootyStats' `/league-list` endpoint and checked against the exact competition and season. The function intentionally requires explicit IDs; it will not guess IDs or assume that a league is included in the subscription.

## Free API test and production coverage

FootyStats documents a public test key (`example`) but the sample data is limited to a historical English Premier League season. It is suitable only for testing response parsing and must not be used to populate the user's 2026/27 competitions. Real season coverage requires a valid API subscription/key and selected leagues.

## Deployment and activation

This function is source code only until reviewed, deployed, and configured with the required secrets. Do not schedule it until:
1. the real API key is configured;
2. the exact season IDs are checked from `/league-list`;
3. a dry validation against known fixtures has confirmed matching and field names;
4. the function is deployed and a controlled run is verified in Supabase.

FootyStats currently documents API packages starting at GBP 29.99/month. No subscription or paid action is performed by this repository change.
