// n8n Code node: "Build feed list" (copied from the workflow export by sync_from_workflow.py)
// One item per Google News search -> the HTTP Request node fetches each feed.
// (I use HTTP Request + Code instead of the RSS Read node because RSS Read is known
//  to only read the first URL when it receives several input items.)
const c = $('Config').first().json;

return c.NEWS_QUERIES.map((query, i) => ({
  json: {
    feed_id: i + 1,
    query,
    url: 'https://news.google.com/rss/search?q=' +
      encodeURIComponent(`${query} when:${c.LOOKBACK_DAYS}d`) +
      '&hl=id&gl=ID&ceid=ID:id',
  },
}));
