import assert from "node:assert/strict";
import test from "node:test";
import { createGitHubClient } from "./client.js";

function repo(id, fields = {}) {
  return {
    id, owner: { id: 1, login: "octocat" }, name: `repo-${id}`, html_url: `https://github.com/octocat/repo-${id}`,
    private: false, visibility: "public", ...fields,
  };
}

test("lists only owned public repositories, including forks, and follows GitHub pagination metadata", async () => {
  const github = createGitHubClient({
    fetcher: async (input) => {
      const url = new URL(input);
      if (url.pathname === "/user/1") return Response.json({ id: 1, login: "octocat" });
      assert.equal(url.pathname, "/users/octocat/repos");
      assert.equal(url.searchParams.get("type"), "owner");
      assert.equal(url.searchParams.get("page"), "2");
      return Response.json([
        repo(11, { fork: true, language: "JavaScript" }),
        repo(12, { private: true, visibility: "private" }),
        repo(13, { owner: { id: 2 } }),
        repo(14, { visibility: "internal" }),
      ], { headers: { Link: '<https://api.github.com/users/octocat/repos?page=3>; rel="next"' } });
    },
  });
  const { repositories, nextPage } = await github.listRepositories("1", 2);
  assert.deepEqual(repositories.map(({ repositoryId }) => repositoryId), ["11"]);
  assert.equal(nextPage, 3);
});

test("revalidates public status and account ownership by immutable repository ID", async () => {
  const data = new Map([
    ["11", repo(11, { name: "renamed" })],
    ["12", repo(12, { private: true, visibility: "private" })],
    ["13", repo(13, { owner: { id: 2 } })],
  ]);
  const github = createGitHubClient({
    fetcher: async (input) => {
      const id = /^\/repositories\/(\d+)$/.exec(new URL(input).pathname)?.[1];
      assert.ok(id);
      return data.has(id) ? Response.json(data.get(id)) : new Response(null, { status: 404 });
    },
  });
  const repository = await github.getRepository("11", "1");
  assert.equal(repository.name, "renamed");
  assert.equal(repository.ownerLogin, "octocat");
  for (const id of ["12", "13", "14"]) assert.equal(await github.getRepository(id, "1"), null);
});

test("exposes only allowlisted OAuth error codes for diagnostics", async () => {
  const input = { code: "code", codeVerifier: "verifier", clientId: "client", clientSecret: "secret" };
  const known = createGitHubClient({
    fetcher: async () => Response.json({ error: "incorrect_client_credentials", error_description: "private detail" }),
  });
  await assert.rejects(() => known.exchangeIdentity(input), (error) =>
    error.code === "GITHUB_AUTH_INVALID" && error.githubProviderCode === "incorrect_client_credentials" &&
    !error.message.includes("private detail"));
  const unknown = createGitHubClient({
    fetcher: async () => Response.json({ error: "unexpected private detail" }),
  });
  await assert.rejects(() => unknown.exchangeIdentity(input), (error) =>
    error.code === "SERVICE_UNAVAILABLE" && !error.githubProviderCode && !error.message.includes("private detail"));
});
