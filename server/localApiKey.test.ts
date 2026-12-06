import assert from "node:assert/strict";
import express from "express";
import type { Server } from "node:http";
import { afterEach, test } from "node:test";
import {
  canManageLocalApiKey,
  clearLocalApiKeyForRequest,
  createLocalApiKeyRouter,
  getLocalApiKeyForRequest,
  isLocalApiKeyConfiguredForRequest,
  resetLocalApiKeyForTests,
  setLocalApiKeyForRequest,
} from "./localApiKey.ts";
import { getProviderRuntimeConfig } from "./aiProvider.ts";

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  AI_PROVIDER: process.env.AI_PROVIDER,
  AI_API_KEY: process.env.AI_API_KEY,
  SILICONFLOW_API_KEY: process.env.SILICONFLOW_API_KEY,
  SILICONFLOW_KEY: process.env.SILICONFLOW_KEY,
  SILICON_FLOW_API_KEY: process.env.SILICON_FLOW_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
};

function restoreEnvironmentValue(name: keyof typeof originalEnvironment): void {
  const value = originalEnvironment[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  resetLocalApiKeyForTests();
  for (const name of Object.keys(originalEnvironment) as Array<
    keyof typeof originalEnvironment
  >) {
    restoreEnvironmentValue(name);
  }
});

function localRequest(method = "POST") {
  return {
    socket: { remoteAddress: "::ffff:127.0.0.1" },
    method,
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "sec-fetch-site": "same-origin",
    },
  };
}

async function listenOnLoopback(app: express.Express): Promise<Server> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("same-origin loopback stores, reports, uses and clears the key in memory", () => {
  process.env.NODE_ENV = "development";
  const request = localRequest();

  assert.equal(canManageLocalApiKey(request), true);
  assert.equal(setLocalApiKeyForRequest(request, "dummy-local-key"), true);
  assert.equal(getLocalApiKeyForRequest(request), "dummy-local-key");
  assert.equal(isLocalApiKeyConfiguredForRequest(request), true);
  assert.equal(clearLocalApiKeyForRequest(request), true);
  assert.equal(getLocalApiKeyForRequest(request), "");
  assert.equal(isLocalApiKeyConfiguredForRequest(request), false);
});

test("local key endpoints return status only and clear the key", async () => {
  process.env.NODE_ENV = "development";
  const app = express();
  app.use(express.json());
  app.use(createLocalApiKeyRouter());
  const server = await listenOnLoopback(app);
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/local-settings/api-key`;

  try {
    const saved = await fetch(url, {
      method: "POST",
      headers: {
        Origin: `http://127.0.0.1:${address.port}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ apiKey: "dummy-endpoint-key" }),
    });
    const savedBody = await saved.text();
    assert.equal(saved.status, 200);
    assert.equal(saved.headers.get("cache-control"), "no-store");
    assert.deepEqual(JSON.parse(savedBody), { configured: true });
    assert.equal(savedBody.includes("dummy-endpoint-key"), false);
    assert.equal(getLocalApiKeyForRequest({
      socket: { remoteAddress: "127.0.0.1" },
      method: "POST",
      headers: {
        host: `127.0.0.1:${address.port}`,
        origin: `http://127.0.0.1:${address.port}`,
      },
    }), "dummy-endpoint-key");

    const cleared = await fetch(url, {
      method: "DELETE",
      headers: { Origin: `http://127.0.0.1:${address.port}` },
    });
    const clearedBody = await cleared.text();
    assert.equal(cleared.status, 200);
    assert.deepEqual(JSON.parse(clearedBody), { configured: false });
    assert.equal(clearedBody.includes("dummy-endpoint-key"), false);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});

test("production endpoint rejects local key mutation", async () => {
  process.env.NODE_ENV = "production";
  const app = express();
  app.use(express.json());
  app.use(createLocalApiKeyRouter());
  const server = await listenOnLoopback(app);
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  try {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/local-settings/api-key`,
      {
        method: "POST",
        headers: {
          Origin: `http://127.0.0.1:${address.port}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ apiKey: "dummy-production-key" }),
      }
    );
    assert.equal(response.status, 403);
    assert.equal((await response.text()).includes("dummy-production-key"), false);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});

test("remote and cross-origin requests cannot read, mutate or clear the local key", () => {
  process.env.NODE_ENV = "development";
  const local = localRequest();
  assert.equal(setLocalApiKeyForRequest(local, "dummy-local-key"), true);

  const remote = {
    ...localRequest(),
    socket: { remoteAddress: "203.0.113.20" },
  };
  assert.equal(canManageLocalApiKey(remote), false);
  assert.equal(setLocalApiKeyForRequest(remote, "attacker-value"), false);
  assert.equal(clearLocalApiKeyForRequest(remote), false);
  assert.equal(getLocalApiKeyForRequest(remote), "");
  assert.equal(isLocalApiKeyConfiguredForRequest(remote), undefined);

  const crossOrigin = {
    ...localRequest(),
    headers: {
      ...localRequest().headers,
      origin: "https://attacker.example",
      "sec-fetch-site": "cross-site",
    },
  };
  assert.equal(canManageLocalApiKey(crossOrigin), false);
  assert.equal(getLocalApiKeyForRequest(crossOrigin), "");
  assert.equal(getLocalApiKeyForRequest(local), "dummy-local-key");
});

test("production rejects local key access and provider overrides while preserving environment keys", () => {
  process.env.NODE_ENV = "production";
  process.env.AI_PROVIDER = "siliconflow";
  delete process.env.AI_API_KEY;
  delete process.env.SILICONFLOW_API_KEY;
  delete process.env.SILICONFLOW_KEY;
  delete process.env.SILICON_FLOW_API_KEY;
  delete process.env.OPENAI_API_KEY;

  const request = localRequest();
  assert.equal(canManageLocalApiKey(request), false);
  assert.equal(setLocalApiKeyForRequest(request, "dummy-production-key"), false);
  assert.equal(getLocalApiKeyForRequest(request), "");
  assert.equal(getProviderRuntimeConfig("dummy-local-key").apiKey, "");

  process.env.SILICONFLOW_API_KEY = "dummy-host-secret";
  assert.equal(getProviderRuntimeConfig("dummy-local-key").apiKey, "dummy-host-secret");
});

test("invalid key values and non-loopback hosts are rejected", () => {
  process.env.NODE_ENV = "development";
  const request = localRequest();
  assert.equal(setLocalApiKeyForRequest(request, "  "), false);
  assert.equal(setLocalApiKeyForRequest(request, "x".repeat(4097)), false);
  assert.equal(setLocalApiKeyForRequest(request, 42), false);

  const nonLoopbackHost = {
    ...localRequest(),
    headers: {
      ...localRequest().headers,
      host: "192.0.2.10:3000",
      origin: "http://192.0.2.10:3000",
    },
  };
  assert.equal(canManageLocalApiKey(nonLoopbackHost), false);
  assert.equal(setLocalApiKeyForRequest(nonLoopbackHost, "dummy-key"), false);
});
