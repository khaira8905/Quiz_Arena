import { START_COUNTDOWN_MS } from "@quizarena/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameManager } from "../src/game/game-manager";
import { MemoryGamePersistence } from "../src/game/persistence";
import { RecordingOutput, makeSnapshot, silentLog } from "./helpers";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-02T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const persistence = new MemoryGamePersistence();
  const abandoned: string[] = [];
  const games = new GameManager(
    () => new RecordingOutput(),
    persistence,
    silentLog,
    async (id) => void abandoned.push(id),
  );
  const room = games.create({
    sessionId: "sess_1",
    code: "QA123456",
    hostId: "user_1",
    snapshot: makeSnapshot(),
  });
  return { games, room, persistence, abandoned };
}

describe("game manager", () => {
  it("ends and saves a game whose host walked away mid-game", async () => {
    const { games, room, persistence } = setup();
    await room.join("Ada");
    room.command("START");
    vi.advanceTimersByTime(START_COUNTDOWN_MS + 25_000); // question locks itself
    expect(room.currentPhase).toBe("QUESTION_LOCKED");
    await vi.advanceTimersByTimeAsync(46 * 60_000);
    expect(room.currentPhase).toBe("FINISHED");
    expect(persistence.finished?.standings).toHaveLength(1);
    games.shutdown();
  });

  it("keeps a finished room in memory while its results are unsaved", async () => {
    const { games, room, persistence } = setup();
    await room.join("Ada");
    persistence.sessionFinished = async () => {
      throw new Error("database down");
    };
    room.command("END");
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(games.get("QA123456")).toBe(room);
    games.shutdown();
  });

  it("drains on shutdown: games in progress end with results saved", async () => {
    const { games, room, persistence } = setup();
    await room.join("Ada");
    room.command("START");
    await games.drain(1_000);
    expect(room.currentPhase).toBe("FINISHED");
    expect(persistence.finished).not.toBeNull();
    games.shutdown();
  });

  it("ends a guest demo on time, wherever it is, and counts only running demos", async () => {
    const { games, room: regular, persistence } = setup();
    const endsAt = Date.now() + 15 * 60_000;
    const demo = games.create({
      sessionId: "sess_demo",
      code: "QA654321",
      hostId: "demo:abc",
      snapshot: makeSnapshot(),
      demo: { endsAt },
    });
    expect(demo.hostView().demo).toEqual({ endsAt });
    expect(regular.hostView().demo).toBeNull();
    expect(games.activeDemoCount).toBe(1);

    await demo.join("Ada");
    demo.command("START");
    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1_000);
    expect(demo.currentPhase).not.toBe("FINISHED");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(demo.currentPhase).toBe("FINISHED");
    expect(persistence.finished?.standings).toHaveLength(1);
    expect(games.activeDemoCount).toBe(0);
    // The ordinary game is untouched by the demo's clock.
    expect(regular.currentPhase).toBe("LOBBY");
    games.shutdown();
  });

  it("ends a demo lobby nobody started, and forgets the timer of a removed room", async () => {
    const { games } = setup();
    const lobby = games.create({
      sessionId: "sess_demo_1",
      code: "QA111111",
      hostId: "demo:one",
      snapshot: makeSnapshot(),
      demo: { endsAt: Date.now() + 60_000 },
    });
    const removed = games.create({
      sessionId: "sess_demo_2",
      code: "QA222222",
      hostId: "demo:two",
      snapshot: makeSnapshot(),
      demo: { endsAt: Date.now() + 60_000 },
    });
    games.remove("QA222222");
    expect(games.activeDemoCount).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lobby.currentPhase).toBe("FINISHED");
    expect(removed.currentPhase).toBe("LOBBY");
    expect(games.activeDemoCount).toBe(0);
    games.shutdown();
  });
});
