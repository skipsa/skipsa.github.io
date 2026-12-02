const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = { ...JSON_HEADERS };
    if (origin && origin === env.ALLOWED_ORIGIN) {
      headers["access-control-allow-origin"] = origin;
      headers["access-control-allow-methods"] = "GET, POST, OPTIONS";
      headers["access-control-allow-headers"] = "content-type";
      headers.vary = "Origin";
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (url.pathname === "/api/votes" && request.method === "GET") {
      try {
        return Response.json({ votes: await readVotes(env) }, { headers });
      } catch (error) {
        return Response.json({ error: "Could not read votes." }, { status: 502, headers });
      }
    }
    if (url.pathname === "/api/vote" && request.method === "POST") {
      if (origin && origin !== env.ALLOWED_ORIGIN) return Response.json({ error: "Origin not allowed." }, { status: 403, headers });
      let payload;
      try { payload = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400, headers }); }
      const { personId, photoId, value } = payload || {};
      if (!/^[a-z0-9_-]{1,40}$/.test(personId || "") || !/^photo-\d{3}$/.test(photoId || "") || !["up", "down", null].includes(value)) {
        return Response.json({ error: "Invalid vote." }, { status: 400, headers });
      }
      try {
        const votes = await updateVote(env, personId, photoId, value);
        return Response.json({ votes }, { headers });
      } catch (error) {
        const status = error.status || 502;
        return Response.json({ error: "Could not save vote." }, { status, headers });
      }
    }
    return Response.json({ error: "Not found." }, { status: 404, headers });
  }
};

function githubHeaders(env) {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${env.GITHUB_TOKEN}`,
    "x-github-api-version": "2022-11-28",
    "user-agent": "family-photo-voting"
  };
}
function fileUrl(env) {
  const path = env.VOTES_PATH || "data/votes.json";
  return `https://api.github.com/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
}
function decodeContent(encoded) {
  const binary = atob(encoded.replace(/\n/g, ""));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function encodeContent(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function getFile(env) {
  const url = `${fileUrl(env)}?ref=${encodeURIComponent(env.VOTES_BRANCH || "votes-data")}`;
  const response = await fetch(url, { headers: githubHeaders(env) });
  if (response.status === 404) return { sha: null, votes: {} };
  if (!response.ok) throw Object.assign(new Error("GitHub read failed"), { status: 502 });
  const file = await response.json();
  return { sha: file.sha, votes: JSON.parse(decodeContent(file.content)) };
}
async function readVotes(env) {
  return (await getFile(env)).votes;
}
async function updateVote(env, personId, photoId, value) {
  const branch = env.VOTES_BRANCH || "votes-data";
  for (let attempt = 0; attempt < 4; attempt++) {
    const file = await getFile(env);
    const votes = file.votes || {};
    votes[personId] ||= {};
    if (value === null) delete votes[personId][photoId];
    else votes[personId][photoId] = value;
    if (Object.keys(votes[personId]).length === 0) delete votes[personId];
    const body = { message: `Update family photo vote`, content: encodeContent(JSON.stringify(votes, null, 2) + "\n"), branch };
    if (file.sha) body.sha = file.sha;
    const response = await fetch(fileUrl(env), { method: "PUT", headers: { ...githubHeaders(env), "content-type": "application/json" }, body: JSON.stringify(body) });
    if (response.ok) return votes;
    if (response.status === 409 || response.status === 422) continue;
    throw Object.assign(new Error("GitHub write failed"), { status: 502 });
  }
  throw Object.assign(new Error("Concurrent vote updates did not settle"), { status: 409 });
}
