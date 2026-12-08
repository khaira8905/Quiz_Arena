import "dotenv/config";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { createDb, type Db } from "../src/db";
import type { GameManager } from "../src/game/game-manager";
import { MemoryGamePersistence } from "../src/game/persistence";
import { TokenService } from "../src/lib/auth";
import { DEMO_EMAIL } from "../src/http/routes/demo";

/** The guest demo over HTTP, against a real Postgres (skipped without DATABASE_URL). */
const hasDb = !!process.env.DATABASE_URL;
const SECRET = "test-secret-test-secret-test-secret-123";

describe.skipIf(!hasDb)("guest demo", () => {
  let app: FastifyInstance;
  let games: GameManager;
  let db: Db;
  const tokens = new TokenService(SECRET);

  const start = (cookie?: string) =>
    app.inject({
      method: "POST",
      url: "/api/demo/start",
      headers: cookie ? { cookie } : {},
    });
  const cookieOf = (res: { headers: Record<string, unknown> }) =>
    String(res.headers["set-cookie"]).split(";")[0]!;

  beforeAll(async () => {
    const config = loadConfig({
      ...process.env,
      JWT_SECRET: SECRET,
      NODE_ENV: "test",
      DEMO_ENABLED: "true",
      DEMO_MAX_GAMES: "2",
      DEMO_MINUTES: "15",
    });
    db = createDb(config.DATABASE_URL);
    ({ app, games } = await buildApp(config, db, {
      persistence: new MemoryGamePersistence(),
      logger: false,
    }));
  });

  afterAll(async () => {
    // Cascades to the demo quiz and its sessions.
    await db?.user.deleteMany({ where: { email: DEMO_EMAIL } });
    await app?.close();
    await db?.$disconnect();
  });

  let first = { code: "", cookie: "" };

  it("opens the sample quiz as a timed demo and hands over a demo-only cookie", async () => {
    const res = await start();
    expect(res.statusCode).toBe(201);
    const body = res.json<{ code: string; endsAt: number }>();
    expect(body.code).toMatch(/^QA\d{6}$/);
    expect(body.endsAt - Date.now()).toBeGreaterThan(14 * 60_000);
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toMatch(/^qa_demo=/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");

    const room = games.get(body.code)!;
    expect(room.hostId).toMatch(/^demo:/);
    expect(room.demo).toEqual({ endsAt: body.endsAt });
    expect(room.quizTitle).toBe("CS Showdown: Warm-up Round");
    expect(room.hostView().questionCount).toBe(8);
    first = { code: body.code, cookie: cookieOf(res) };
  });

  it("sends a browser back to its running demo instead of opening another", async () => {
    const res = await start(first.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ code: first.code });
    expect(games.activeDemoCount).toBe(1);
  });

  it("gives the demo cookie a socket ticket for its own game only", async () => {
    const ok = await app.inject({
      url: `/api/auth/socket-ticket?code=${first.code}`,
      headers: { cookie: first.cookie },
    });
    expect(ok.statusCode).toBe(200);
    const sub = await tokens.verify(ok.json<{ ticket: string }>().ticket, "socket");
    expect(sub).toBe(games.get(first.code)!.hostId);

    const otherGame = await app.inject({
      url: "/api/auth/socket-ticket?code=QA000000",
      headers: { cookie: first.cookie },
    });
    expect(otherGame.statusCode).toBe(401);
    const noCode = await app.inject({
      url: "/api/auth/socket-ticket",
      headers: { cookie: first.cookie },
    });
    expect(noCode.statusCode).toBe(401);
  });

  it("opens no admin route to a demo visitor", async () => {
    for (const url of [
      "/api/auth/me",
      "/api/dashboard",
      "/api/sessions",
      "/api/quizzes",
      "/api/team",
    ]) {
      const res = await app.inject({ url, headers: { cookie: first.cookie } });
      expect(res.statusCode, url).toBe(401);
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/sessions",
      headers: { cookie: first.cookie },
      payload: { quizId: "anything" },
    });
    expect(created.statusCode).toBe(401);
    // Nor can anyone sign in as the demo account.
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: DEMO_EMAIL, password: "guess-the-password" },
    });
    expect(login.statusCode).toBe(401);
  });

  it("runs only a few demos at once", async () => {
    const second = await start();
    expect(second.statusCode).toBe(201);
    const third = await start();
    expect(third.statusCode).toBe(429);
    expect(third.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(games.activeDemoCount).toBe(2);
  });
});

describe.skipIf(!hasDb)("guest demo switched off", () => {
  it("is not there unless DEMO_ENABLED is set", async () => {
    const config = loadConfig({ ...process.env, JWT_SECRET: SECRET, NODE_ENV: "test" });
    const db = createDb(config.DATABASE_URL);
    const { app } = await buildApp(config, db, {
      persistence: new MemoryGamePersistence(),
      logger: false,
    });
    try {
      const res = await app.inject({ method: "POST", url: "/api/demo/start" });
      expect(res.statusCode).toBe(404);
    } finally {
      await app.close();
      await db.$disconnect();
    }
  });
});
