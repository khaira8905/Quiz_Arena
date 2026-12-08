import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "qa_session";
/** Guest demo: lets this browser host one demo game, and nothing else. */
export const DEMO_COOKIE = "qa_demo";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
/** Socket tickets are single-purpose and short-lived: fetched over the cookie-authenticated API, used once on connect. */
const SOCKET_TICKET_TTL_SECONDS = 60;

type Purpose = "session" | "socket" | "oauth" | "demo";

export class TokenService {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  private sign(userId: string, purpose: Purpose, ttlSeconds: number, version = 0) {
    return new SignJWT({ purpose, sv: version })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setIssuer("quizarena")
      .setAudience(`quizarena:${purpose}`)
      .setExpirationTime(`${ttlSeconds}s`)
      .sign(this.key);
  }

  /** `version` is the user's sessionVersion; tokens from an older version are refused. */
  signSession(userId: string, version: number) {
    return this.sign(userId, "session", SESSION_TTL_SECONDS, version);
  }

  async verifySession(token: string): Promise<{ userId: string; version: number } | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: "quizarena",
        audience: "quizarena:session",
        algorithms: ["HS256"],
      });
      if (typeof payload.sub !== "string") return null;
      return { userId: payload.sub, version: typeof payload.sv === "number" ? payload.sv : 0 };
    } catch {
      return null;
    }
  }

  signSocketTicket(userId: string) {
    return this.sign(userId, "socket", SOCKET_TICKET_TTL_SECONDS);
  }

  /**
   * Guest demo host credential. The subject is the room's in-memory host key ("demo:…"),
   * never a user id, and the token names the one game it may run.
   */
  signDemo(hostKey: string, code: string, ttlSeconds: number) {
    return new SignJWT({ purpose: "demo", code })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(hostKey)
      .setIssuedAt()
      .setIssuer("quizarena")
      .setAudience("quizarena:demo")
      .setExpirationTime(`${ttlSeconds}s`)
      .sign(this.key);
  }

  async verifyDemo(token: string): Promise<{ hostKey: string; code: string } | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: "quizarena",
        audience: "quizarena:demo",
        algorithms: ["HS256"],
      });
      if (typeof payload.sub !== "string" || !payload.sub.startsWith("demo:")) return null;
      if (typeof payload.code !== "string") return null;
      return { hostKey: payload.sub, code: payload.code };
    } catch {
      return null;
    }
  }

  /** OAuth `state`: binds the Google round trip to this user and a one-time nonce cookie. */
  signOAuthState(userId: string, nonce: string) {
    return new SignJWT({ purpose: "oauth", nonce })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setIssuer("quizarena")
      .setAudience("quizarena:oauth")
      .setExpirationTime("600s")
      .sign(this.key);
  }

  async verifyOAuthState(token: string): Promise<{ userId: string; nonce: string } | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: "quizarena",
        audience: "quizarena:oauth",
        algorithms: ["HS256"],
      });
      if (typeof payload.sub !== "string" || typeof payload.nonce !== "string") return null;
      return { userId: payload.sub, nonce: payload.nonce };
    } catch {
      return null;
    }
  }

  /** Returns the user id, or null for any invalid/expired/mis-scoped token. */
  async verify(token: string, purpose: Purpose): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: "quizarena",
        audience: `quizarena:${purpose}`,
        algorithms: ["HS256"],
      });
      return typeof payload.sub === "string" ? payload.sub : null;
    } catch {
      return null;
    }
  }
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

/** A real hash compared against for unknown emails, so login timing doesn't reveal which exist. */
let dummyHash: Promise<string> | null = null;
export const getDummyHash = () => (dummyHash ??= bcrypt.hash("quizarena-timing-equaliser", 12));

/** Reconnect tokens: 32 random bytes for the player, only the SHA-256 is stored. */
export function createPlayerToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function tokensMatch(token: string, hash: string) {
  const a = Buffer.from(hashToken(token), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
