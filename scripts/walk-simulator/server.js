/* global AbortController, AbortSignal */
// A separate local origin keeps the simulator's storage, session and service workers
// away from both the live app and the normal Netlify Dev preview.
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const root = path.resolve(__dirname, "../..");
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2"
};
const player = {
  id: "dfecdda0-00e9-4bfc-a85c-85d3ac31a501",
  username: "local-walker",
  level: 1,
  wild_points: 0
};
const sample = {
  player,
  player_session: { token: "local-walk-only", expires_at: "2099-01-01T00:00:00Z" },
  state: {},
  quests: [],
  surveys: [],
  player_surveys: [],
  player_inventory: [],
  player_equipment: {},
  player_achievements: [],
  identification_claims: [],
  niches: [],
  parties: [],
  members: [],
  messages: [],
  interactions: []
};
const reads = new Set([
  "get-bootstrap",
  "get-player-bootstrap-details",
  "get-quests",
  "get-player-interactions",
  "get-nearby-parties",
  "get-nearby-local-niches",
  "get-nearby-player-presence"
]);

function html(source) {
  // No modifications to the real app shell. Fail closed if the entry point changes.
  if (!source.includes("</head>")) throw Error("Missing GridWild head");
  return source
    .replace("<title>GridWild</title>", "<title>Simulated GPS · GridWild</title>")
    .replace(
      "</head>",
      '<link rel="stylesheet" href="/walk.css"><script src="/framing.js"></script><script src="/walk.js"></script></head>'
    )
    .replace(
      /<script src="js\/gw-(?:achievements|presence|observation-outbox|draft-backup|party-live|walk-prompt)\.js"><\/script>/g,
      ""
    );
}

let national;
// The CDN's browser CORS list is limited to known ports. Read only public map
// assets, keeping PMTiles byte ranges. Never proxy functions, cookies or credentials.
async function asset(req, res, pathname) {
  const pilot = /^\/terrain\/pilot-m1-g2-v1\/(?:coverage\.json|groups\/(?:11|13)\/\d+\/\d+\.bin)$/.test(pathname);
  const preview = /^\/terrain\/preview-us-m1-g2-v1\/(?:coverage\.json|groups\/((?:11|13)\/\d{1,4}\/\d{1,4})\.bin)$/.exec(pathname);
  if (preview) {
    // Never request or publish the national index on the CDN during preview.
    national ||= require("../terrain-release").nationalCoverage();
    if (!preview[1]) {
      res.writeHead(200, { "Content-Type": "application/json", "Content-Length": national.index.length });
      return res.end(national.index);
    }
    if (!require("../../js/gw-here-relief").covered(national.groups, preview[1]))
      return res.writeHead(404).end();
    pathname = "/terrain/us-m1-g2-v1/groups/" + preview[1] + ".bin";
  } else if (!pilot && (!/^\/(?:osm\/protomaps|previews)\/[\w./-]+$/.test(pathname) || pathname.includes("..")))
    return res.writeHead(404).end();
  const headers = { "accept-encoding": "identity" };
  for (const key of ["range", "if-match", "if-none-match"]) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }
  const stop = new AbortController();
  res.once("close", () => stop.abort());
  const remote = await fetch("https://assets.gridwild.com" + pathname, {
    method: req.method,
    headers,
    redirect: "error",
    signal: AbortSignal.any([stop.signal, AbortSignal.timeout(30000)])
  });
  for (const key of [
    "etag",
    "accept-ranges",
    "content-type",
    "content-range",
    "last-modified",
    "cache-control"
  ]) {
    if (remote.headers.has(key)) res.setHeader(key, remote.headers.get(key));
  }
  if (!remote.headers.has("content-encoding") && remote.headers.has("content-length"))
    res.setHeader("Content-Length", remote.headers.get("content-length"));
  res.writeHead(remote.status);
  if (remote.body) await pipeline(Readable.fromWeb(remote.body), res);
  else res.end();
}

async function respond(req, res) {
  const host = req.headers.host;
  if (
    !["localhost", "127.0.0.1"].some((name) => host === name + ":" + req.socket.localPort) ||
    (req.headers.origin && req.headers.origin !== "http://" + host)
  )
    return res.writeHead(403).end();
  const { pathname, searchParams } = new URL(req.url, "http://" + host);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (pathname.startsWith("/.netlify/functions/")) {
    const name = pathname.slice("/.netlify/functions/".length);
    req.resume();
    const data = reads.has(name) ? sample : name === "inat-token" ? { connected: false } : null;
    return res
      .writeHead(data ? 200 : 403, { "Content-Type": "application/json" })
      .end(
        JSON.stringify(data || { error: "Account changes are disabled in the walking simulator." })
      );
  }
  if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(405).end();
  if (pathname.startsWith("/map-data/")) return asset(req, res, pathname.slice("/map-data".length));
  if (pathname === "/camera" || pathname === "/heat" || pathname === "/" || pathname === "/index.html") {
    const ancestors = pathname === "/" && searchParams.has("lw") ? "'self'" : "'none'";
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-ancestors " + ancestors + "; form-action 'none'; base-uri 'none'"
    );
    res.setHeader("Permissions-Policy", "geolocation=(), camera=(), microphone=()");
    if (pathname === "/camera" || pathname === "/heat")
      return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(await fs.readFile(path.join(__dirname, pathname.slice(1) + ".html"), "utf8"));
    let page = html(await fs.readFile(path.join(root, "index.html"), "utf8"));
    if (searchParams.has("lw") && searchParams.has("heatStudy"))
      page = page.replace("</head>", '<script src="/heat-study.js"></script></head>');
    return res
      .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end(page);
  }
  const type = types[path.extname(pathname)];
  const tool = ["/walk.js", "/walk.css", "/framing.js", "/heat-study.js"].includes(pathname);
  if (
    !type ||
    pathname.includes("..") ||
    (!tool &&
      !/^\/(?:manifest\.webmanifest|favicon\.ico|connection-check\.json|(?:js|css|vendor|assets|config)\/[\w./-]+)$/.test(
        pathname
      ))
  )
    return res.writeHead(404).end();
  const body = await fs.readFile(path.join(tool ? __dirname : root, pathname.slice(1)));
  res.writeHead(200, { "Content-Type": type }).end(body);
}

function createServer() {
  return http.createServer((req, res) =>
    respond(req, res).catch((error) => {
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy();
      res.writeHead(error.code === "ENOENT" ? 404 : 502).end();
    })
  );
}

if (require.main === module) {
  const server = createServer();
  const heat = process.argv.includes("--heat");
  const port = heat ? 8893 : process.argv.includes("--camera") ? 8892 : 8891;
  server.on("error", (error) => {
    console.error(
      error.code === "EADDRINUSE"
        ? "Port " + port + " is already in use. Check the existing simulator."
        : error.message
    );
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () =>
    console.log("GridWild walking simulator at http://localhost:" + port + "/" + (heat ? "heat" : port === 8892 ? "camera" : ""))
  );
}
module.exports = { createServer };
