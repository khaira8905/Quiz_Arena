import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  SAMPLE_QUIZ_DESCRIPTION,
  SAMPLE_QUIZ_TITLE,
  sampleQuestionsCreate,
} from "../../game/sample-quiz";
import { DEMO_COOKIE, hashPassword } from "../../lib/auth";
import { AppError } from "../../lib/errors";
import type { AppContext } from "../context";
import { loadQuizForSession, openSession } from "./sessions";

/**
 * The guest demo: anyone can open the sample quiz from the landing page and host it, with no
 * account. The visitor gets a cookie that can run that one game and nothing else: it is not a
 * session cookie, so no admin route accepts it, and the socket ticket it buys names a host key
 * that only that game's room has.
 */

/** The account demo games are stored under. Disabled with a random password: nobody signs in as it. */
export const DEMO_EMAIL = "guest-demo@quizarena.invalid";
/** Demo sessions older than this are deleted, so the database doesn't fill up with them. */
const DEMO_HISTORY_MS = 24 * 60 * 60_000;
/** The cookie outlives the game a little, so the host still sees the final screen. */
const DEMO_COOKIE_GRACE_SECONDS = 20 * 60;

interface DemoContent {
  userId: string;
  quizId: string;
}

async function ensureDemoContent(ctx: AppContext): Promise<DemoContent> {
  const user = await ctx.db.user.upsert({
    where: { email: DEMO_EMAIL },
    update: {},
    create: {
      email: DEMO_EMAIL,
      name: "Guest demo",
      passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
      role: "ORGANISER",
      disabled: true,
    },
  });
  const existing = await ctx.db.quiz.findFirst({
    where: { ownerId: user.id, title: SAMPLE_QUIZ_TITLE },
    select: { id: true },
  });
  if (existing) return { userId: user.id, quizId: existing.id };
  const quiz = await ctx.db.quiz.create({
    data: {
      ownerId: user.id,
      title: SAMPLE_QUIZ_TITLE,
      description: SAMPLE_QUIZ_DESCRIPTION,
      status: "PUBLISHED",
      defaultTimerSec: 20,
      // A visitor may open the player screen after pressing Start.
      allowLateJoin: true,
      participantLimit: 40,
      readingMode: "TIMED",
      readingTimeSec: 3,
      questions: { create: sampleQuestionsCreate() },
    },
    select: { id: true },
  });
  return { userId: user.id, quizId: quiz.id };
}

/** The demo host key this browser holds for `code`, if any. */
export async function demoHostFor(
  ctx: AppContext,
  req: FastifyRequest,
  code: string,
): Promise<string | null> {
  const token = req.cookies[DEMO_COOKIE];
  if (!token || token.length > 2048) return null;
  const demo = await ctx.tokens.verifyDemo(token);
  return demo && demo.code === code ? demo.hostKey : null;
}

export function demoRoutes(app: FastifyInstance, ctx: AppContext) {
  let content: Promise<DemoContent> | null = null;
  const demoContent = () =>
    (content ??= ensureDemoContent(ctx).catch((err: unknown) => {
      content = null;
      throw err;
    }));
  /** Starts in flight, counted against the limit so a burst can't overshoot it. */
  let starting = 0;

  app.post(
    "/api/demo/start",
    // Per visitor IP; the overall limit is DEMO_MAX_GAMES games at once.
    { config: { rateLimit: { max: 6, timeWindow: "10 minutes" } } },
    async (req, reply) => {
      if (!ctx.config.DEMO_ENABLED)
        throw new AppError("NOT_FOUND", "The demo isn't available on this server.");
      reply.header("cache-control", "no-store");

      // This browser already has a demo running: send it back there instead of opening another.
      const held = req.cookies[DEMO_COOKIE];
      const mine = held && held.length < 2048 ? await ctx.tokens.verifyDemo(held) : null;
      const current = mine ? ctx.games.get(mine.code) : undefined;
      if (mine && current?.demo && current.hostId === mine.hostKey && !current.isFinished)
        return { code: current.code, endsAt: current.demo.endsAt };

      if (ctx.games.activeDemoCount + starting >= ctx.config.DEMO_MAX_GAMES)
        throw new AppError(
          "RATE_LIMITED",
          "Every demo arena is in use right now. Try again in a few minutes.",
        );

      starting++;
      try {
        let demo = await demoContent();
        let quiz = await loadQuizForSession(ctx, { id: demo.quizId, ownerId: demo.userId });
        if (!quiz) {
          // Someone deleted the demo account or quiz: make them again.
          content = null;
          demo = await demoContent();
          quiz = await loadQuizForSession(ctx, { id: demo.quizId, ownerId: demo.userId });
          if (!quiz) throw new AppError("INTERNAL");
        }

        ctx.db.quizSession
          .deleteMany({
            where: {
              hostId: demo.userId,
              createdAt: { lt: new Date(Date.now() - DEMO_HISTORY_MS) },
            },
          })
          .catch((err: unknown) => req.log.warn({ err }, "could not clear old demo sessions"));

        const endsAt = Date.now() + ctx.config.DEMO_MINUTES * 60_000;
        const hostKey = `demo:${randomBytes(18).toString("base64url")}`;
        const session = await openSession(ctx, quiz, demo.userId, { hostKey, demo: { endsAt } });

        const ttl = ctx.config.DEMO_MINUTES * 60 + DEMO_COOKIE_GRACE_SECONDS;
        reply.setCookie(DEMO_COOKIE, await ctx.tokens.signDemo(hostKey, session.code, ttl), {
          httpOnly: true,
          secure: ctx.config.isProd,
          sameSite: "lax",
          path: "/",
          maxAge: ttl,
        });
        req.log.info({ code: session.code }, "demo game started");
        return reply.code(201).send({ code: session.code, endsAt });
      } finally {
        starting--;
      }
    },
  );
}
