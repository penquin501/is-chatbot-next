import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server.js";

import {
  classifyMiddlewareAccess,
  decideMiddlewareAction,
} from "./middleware-access-policy.ts";

const matcher =
  "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)";

test("keeps landing, information and authentication pages public", () => {
  for (const pathname of [
    "/",
    "/about",
    "/contact",
    "/auth/login",
    "/auth/callback",
    "/auth/confirm",
  ]) {
    assert.equal(classifyMiddlewareAccess(pathname), "public");
  }
});

test("classifies APIs separately from protected application pages", () => {
  assert.equal(classifyMiddlewareAccess("/api"), "api");
  assert.equal(classifyMiddlewareAccess("/api/chat_rec_profile"), "api");
  assert.equal(
    classifyMiddlewareAccess("/api/chat_rec_profile/session"),
    "api"
  );
  assert.equal(classifyMiddlewareAccess("/chat"), "protected");
  assert.equal(classifyMiddlewareAccess("/chat/session-1"), "protected");
  assert.equal(classifyMiddlewareAccess("/protected"), "protected");
});

test("allows authenticated requests and handles unauthenticated routes by type", () => {
  for (const pathname of ["/", "/chat", "/api/chat_rec_profile"]) {
    assert.equal(decideMiddlewareAction(pathname, true), "continue");
  }

  assert.equal(decideMiddlewareAction("/", false), "continue");
  assert.equal(decideMiddlewareAction("/auth/login", false), "continue");
  assert.equal(
    decideMiddlewareAction("/api/chat_rec_profile", false),
    "api_unauthorized"
  );
  assert.equal(decideMiddlewareAction("/chat", false), "redirect_login");
});

test("matches dynamic routes and excludes framework or image assets", () => {
  const config = { matcher: [matcher] };
  const dynamicPaths = [
    "/",
    "/auth/login",
    "/chat",
    "/chat/session-1",
    "/api/chat_rec_profile",
  ];
  const assetPaths = [
    "/_next/static/chunk.js",
    "/_next/image",
    "/favicon.ico",
    "/logo.svg",
    "/car.jpg",
  ];

  for (const pathname of dynamicPaths) {
    assert.equal(
      unstable_doesMiddlewareMatch({
        config,
        url: `http://localhost:3000${pathname}`,
      }),
      true
    );
  }
  for (const pathname of assetPaths) {
    assert.equal(
      unstable_doesMiddlewareMatch({
        config,
        url: `http://localhost:3000${pathname}`,
      }),
      false
    );
  }
});

test("keeps the tested matcher synchronized with middleware config", async () => {
  const source = await readFile(
    new URL("../../middleware.ts", import.meta.url),
    "utf8"
  );

  assert.ok(source.includes(`'${matcher.replaceAll("\\", "\\\\")}'`));
  assert.doesNotMatch(source, /webp\)\$\|\)/);
});
