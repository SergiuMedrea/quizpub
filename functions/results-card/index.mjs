/**
 * FaaS function "results-card": turns the final ranking of a game into a shareable SVG card.
 *
 * Written against the AWS Lambda programming model (one stateless handler, JSON event in,
 * JSON result out, no server code), so it runs unchanged on AWS Lambda. Locally it runs in
 * the official Lambda base image, whose Runtime Interface Emulator serves the Lambda invoke API:
 *
 *   POST http://results-card:8080/2015-03-31/functions/function/invocations   (body = the event)
 *
 * Event:  { gameId, code, packName, results: { finishedAt, ranking: [{ rank, nickname, score }] } }
 * Result: { contentType: 'image/svg+xml', body: '<svg ...>' }
 */
export const handler = async (event) => {
  const ranking = Array.isArray(event?.results?.ranking) ? event.results.ranking : [];
  if (typeof event?.gameId !== 'string') throw new Error('gameId is required');

  const shown = ranking.slice(0, 8);
  const width = 600;
  const rowHeight = 44;
  const height = 170 + Math.max(shown.length, 1) * rowHeight + 40;
  const medals = ['#f5c518', '#c0c0c0', '#cd7f32'];

  const rows = shown.length
    ? shown
        .map((p, i) => {
          const y = 170 + i * rowHeight;
          const color = medals[p.rank - 1] ?? '#3b4a6b';
          return `
  <rect x="30" y="${y - 30}" width="${width - 60}" height="${rowHeight - 6}" rx="8" fill="#1c2540"/>
  <circle cx="58" cy="${y - 11}" r="14" fill="${color}"/>
  <text x="58" y="${y - 6}" font-size="14" text-anchor="middle" fill="#0b1020" font-weight="bold">${p.rank}</text>
  <text x="85" y="${y - 5}" font-size="18" fill="#ffffff">${escape(p.nickname)}</text>
  <text x="${width - 50}" y="${y - 5}" font-size="18" fill="#9fd3ff" text-anchor="end">${Number(p.score) || 0} pts</text>`;
        })
        .join('')
    : `<text x="${width / 2}" y="160" font-size="18" fill="#cccccc" text-anchor="middle">Nobody played this time</text>`;

  const winner = shown[0] ? `Winner: ${escape(shown[0].nickname)}` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif">
  <rect width="100%" height="100%" rx="16" fill="#0b1020"/>
  <text x="30" y="55" font-size="30" font-weight="bold" fill="#ffffff">QuizPub results</text>
  <text x="30" y="85" font-size="16" fill="#9aa4bf">${escape(event.packName ?? '')} · room ${escape(event.code ?? '')}</text>
  <text x="30" y="118" font-size="20" fill="#f5c518">${winner}</text>${rows}
  <text x="30" y="${height - 18}" font-size="12" fill="#5c6785">${escape(event.results?.finishedAt ?? '')} · rendered by the results-card function</text>
</svg>`;

  return { contentType: 'image/svg+xml', body: svg };
};

function escape(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}
