import "dotenv/config";
import { hashPassword } from "../src/lib/auth";
import { createDb } from "../src/db";
import {
  SAMPLE_QUIZ_DESCRIPTION,
  SAMPLE_QUIZ_TITLE,
  sampleQuestionsCreate,
} from "../src/game/sample-quiz";

/**
 * Creates the first admin account (from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD) and a sample
 * published quiz so a fresh install can go live in under a minute. Safe to re-run.
 */
async function main() {
  const url = process.env.DATABASE_URL;
  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!url) throw new Error("DATABASE_URL is required");
  if (!email || !password) throw new Error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required");
  if (password.length < 10) throw new Error("SEED_ADMIN_PASSWORD must be at least 10 characters");

  const db = createDb(url);
  const admin = await db.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: process.env.SEED_ADMIN_NAME ?? "Arena Admin",
      passwordHash: await hashPassword(password),
      role: "ADMIN",
    },
  });

  const title = SAMPLE_QUIZ_TITLE;
  const existing = await db.quiz.findFirst({ where: { ownerId: admin.id, title } });
  if (!existing) {
    await db.quiz.create({
      data: {
        ownerId: admin.id,
        title,
        description: SAMPLE_QUIZ_DESCRIPTION,
        status: "PUBLISHED",
        defaultTimerSec: 20,
        questions: { create: sampleQuestionsCreate() },
      },
    });
  }

  console.log(`Seeded admin ${email}${existing ? "" : " and sample quiz"}.`);
  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
