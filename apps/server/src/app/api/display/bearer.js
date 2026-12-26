// @req FR-310 — display and ticket tokens travel in the Authorization header, so
//   they stay out of URLs and server logs.
export function bearerToken(request) {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')
  return match?.[1]
}
