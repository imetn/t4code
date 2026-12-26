// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/global-date -- The native OAuth loopback listener and keyring live in Electron's main process.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodePath from "node:path";
import {
  googleDirectoryClient,
  googleDirectoryScope,
} from "@t3tools/client-runtime/t4/google-directory";
import { DirectoryCommand, DirectoryResult } from "@t3tools/contracts/t4/googleDirectory";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { net, safeStorage } from "electron";
import * as DesktopCustomFrontend from "../app/DesktopCustomFrontend.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronShell from "../electron/ElectronShell.ts";
import { GOOGLE_DIRECTORY_CHANNEL } from "../ipc/channels.ts";
import { makeIpcMethod } from "../ipc/DesktopIpc.ts";

declare const __T4_GOOGLE_DESKTOP_ID__: string;
declare const __T4_GOOGLE_DESKTOP_INSTALLED_KEY__: string;

async function authorize(clientId: string, open: (url: string) => Promise<void>) {
  const verifier = NodeCrypto.randomBytes(48).toString("base64url");
  const state = NodeCrypto.randomBytes(32).toString("base64url");
  const server = NodeHttp.createServer();
  const code = Promise.withResolvers<string>();
  const timer = setTimeout(() => code.reject(new Error("Sign-in timed out")), 180_000);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing callback address");
    const origin = "http://127.0.0.1:" + address.port;
    const redirect = origin + "/";
    server.on("request", (req, res) => {
      const callback = URL.parse(req.url ?? "", redirect);
      if (
        req.method !== "GET" ||
        req.headers.host !== new URL(origin).host ||
        !callback ||
        callback.origin !== origin ||
        callback.pathname !== "/" ||
        callback.searchParams.get("state") !== state
      ) {
        res.writeHead(400).end();
        return;
      }
      const value = callback.searchParams.get("code");
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      });
      res.end("Return to T4 Code.");
      if (value) code.resolve(value);
      else code.reject(new Error("Sign-in cancelled"));
    });
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      redirect_uri: redirect,
      state,
      scope: googleDirectoryScope,
      access_type: "offline",
      prompt: "select_account consent",
      code_challenge: NodeCrypto.createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    void open("https://accounts.google.com/o/oauth2/v2/auth?" + params.toString()).catch(
      code.reject,
    );
    return {
      grant_type: "authorization_code",
      code: await code.promise,
      redirect_uri: redirect,
      code_verifier: verifier,
    };
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}

const tokenResponse = Schema.Struct({
  access_token: Schema.NonEmptyString,
  expires_in: Schema.Number,
  refresh_token: Schema.optional(Schema.String),
});

function makeDirectory(stateDir: string, open: (url: string) => Promise<void>) {
  const clientId = __T4_GOOGLE_DESKTOP_ID__;
  const path = NodePath.join(
    stateDir,
    "google-directory-" +
      NodeCrypto.createHash("sha256").update(clientId).digest("hex").slice(0, 16),
  );
  let access: { token: string; until: number } | null = null;
  let refresh: string | undefined;
  const canPersist = () =>
    safeStorage.isEncryptionAvailable() &&
    safeStorage.getSelectedStorageBackend?.() !== "basic_text";
  async function signOut() {
    refresh = undefined;
    access = null;
    await NodeFSP.rm(path, { force: true });
  }
  return googleDirectoryClient(
    {
      signOut,
      async token(interactive) {
        if (interactive) await signOut();
        if (access && access.until > Date.now()) return access.token;
        if (!interactive && !refresh && canPersist()) {
          const encrypted = await NodeFSP.readFile(path).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return null;
            throw error;
          });
          if (encrypted) refresh = safeStorage.decryptString(encrypted);
        }
        if (!interactive && !refresh) return null;
        const grant = interactive
          ? await authorize(clientId, open)
          : { grant_type: "refresh_token", refresh_token: refresh! };
        const response = await net.fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(20_000),
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            ...grant,
            client_id: clientId,
            ...(__T4_GOOGLE_DESKTOP_INSTALLED_KEY__
              ? { client_secret: __T4_GOOGLE_DESKTOP_INSTALLED_KEY__ }
              : {}),
          }).toString(),
        });
        if (!response.ok) {
          if (response.status === 400 && !interactive) await signOut();
          throw new Error("Google authorization failed");
        }
        const result = Schema.decodeUnknownSync(tokenResponse)(await response.json());
        if (result.refresh_token) {
          refresh = result.refresh_token;
          if (canPersist())
            await NodeFSP.writeFile(path, safeStorage.encryptString(refresh), { mode: 0o600 });
        }
        access = {
          token: result.access_token,
          until: Date.now() + (result.expires_in - 90) * 1000,
        };
        return result.access_token;
      },
    },
    (url, init) => net.fetch(url instanceof URL ? url.href : url, init),
  );
}

let directory: ReturnType<typeof makeDirectory> | undefined;

export const googleDirectory = makeIpcMethod({
  channel: GOOGLE_DIRECTORY_CHANNEL,
  payload: DirectoryCommand,
  result: DirectoryResult,
  handler: Effect.fn("desktop.ipc.googleDirectory")(function* (command) {
    const frontend = yield* DesktopCustomFrontend.DesktopCustomFrontend;
    if (
      typeof __T4_GOOGLE_DESKTOP_ID__ === "undefined" ||
      !__T4_GOOGLE_DESKTOP_ID__ ||
      frontend.current() !== undefined
    )
      return yield* Effect.die(new Error("Directory unavailable"));
    const { stateDir } = yield* DesktopEnvironment.DesktopEnvironment;
    const shell = yield* ElectronShell.ElectronShell;
    const run = Effect.runPromiseWith(yield* Effect.context<never>());
    const client = (directory ??= makeDirectory(stateDir, async (url) => {
      await run(shell.openExternal(url));
    }));
    return yield* Effect.promise(() => client(command));
  }),
});
