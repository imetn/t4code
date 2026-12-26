# T4 Code Accounts, Remote Access & Self-Hosted Relay

T4 Code works **without any account or relay server** for local development, LAN access, and direct Tailscale / HTTPS connections. In builds with **Google devices**, you can discover your computers through your Google account without running a Relay. **T4 Connect** adds cross-machine linking and optional managed tunnel fallback through your own Relay.

Unlike upstream's Clerk-only cloud setup, T4 Code supports **self-hosted Relay Google OAuth (`relay-google`)** directly out of the box with **zero Clerk dependency**, while remaining compatible with Clerk if you choose to configure one.

---

## 1. Choosing Your Connection Mode

| Mode                                        | Account required?               | Relay server required? | Best for                                                                                 |
| ------------------------------------------- | ------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------- |
| **Local**                                   | No                              | No                     | Single-machine desktop or web use                                                        |
| **Direct remote (LAN / Tailscale / HTTPS)** | No                              | No                     | Connecting across your own network or Tailscale tailnet via URL / QR / pairing code      |
| **Google devices**                          | Yes (Google)                    | No                     | Finding the direct addresses of computers you added to your Google account                |
| **T4 Connect (Self-Hosted Relay)**          | Yes (your Relay's Google OAuth) | Yes (your own Relay)   | Multi-machine auto-discovery, mobile access across networks, and managed tunnel fallback |

### Google devices

On a computer you manage, enable network access or Tailscale HTTPS. In connection settings, sign in under **Google devices** and choose **Add this computer**. Review its name and addresses before confirming. On your phone, tablet or another computer, sign in to the same account under **Google devices**. Open the list or refresh it, choose a reachable address and complete the usual pairing process. The two devices still need a direct network route. Use HTTPS when connecting from a secure browser page.

If an address changes, choose **Update addresses** on the computer. Removing a computer from the list leaves existing pairings intact. Signing out only disconnects this client's directory. A browser tab keeps its Google access token in memory for the current session.

The directory stores the device name, environment ID and direct origins in [Google Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata) using the `drive.appdata` scope. Pairing codes, connection credentials, chat history and project files stay out of the directory. Google devices never provides a tunnel or grants access to a computer.

#### Build a distribution with Google devices

Use a separate build profile and set `T4_GOOGLE_DIRECTORY_ONLY=1` for every component, including the bundled server and web app. This clears inherited Relay and Clerk defaults. Leave this flag unset in existing private builds. Users can still configure their own Relay manually. Use the normal Expo build process for mobile. The private iOS packaging helper expects a configured Relay.

Enable the Drive API in one Google Cloud project shared by all clients. Configure an external OAuth audience for public distribution and add test accounts during testing. Set only the client IDs for the platforms you ship. With no client configured the corresponding sign-in entry stays hidden.

- **Desktop** uses a [Desktop app OAuth client](https://developers.google.com/identity/protocols/oauth2/native-app) in `T4_GOOGLE_DESKTOP_CLIENT_ID`. If required for Google token exchange, set `T4_GOOGLE_DESKTOP_INSTALLED_KEY` to the installed-app credential from that desktop client. Treat this value as public because it ships in the binary. Never supply a Web client secret or a Relay secret.
- **Web** uses `T4_GOOGLE_WEB_CLIENT_ID` and [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model). Register the exact HTTPS JavaScript origins where you host the app.
- **iOS** uses `T4_GOOGLE_IOS_CLIENT_ID` for the bundle identifier of the chosen variant. Expo registers the reversed client ID as a callback scheme.
- **Android** uses `T4_GOOGLE_WEB_CLIENT_ID` from the same project. Also register an Android OAuth client for the package name and signing certificate SHA-1 of each variant you distribute.

Both mobile platforms require a new [native build](https://react-native-google-signin.github.io/docs/setting-up/expo) with Google Sign-In. An over-the-air JavaScript update alone cannot add the native SDK. Before distribution, verify publication and pairing with two devices on the same account and check that a second account sees its own list.

### About prebuilt GitHub Releases

Prebuilt desktop/CLI binaries published under [imetn/t4code Releases](https://github.com/imetn/t4code/releases) may include a private Relay restricted to allowlisted accounts. Availability of Google devices depends on the build configuration.

If you download a prebuilt binary:

- **For local, LAN, or Tailscale direct access**: ignore T4 Connect sign-in — everything works locally and directly out of the box.
- **For T4 Connect cloud discovery / tunneling**: deploy your own Relay (Section 3) and enter your Relay URL at runtime in Desktop, Web, Mobile, or CLI (Section 4) — **no source rebuild is required**.

---

## 2. How Authentication & Routing Work

### Automatic auth-mode discovery (`relay-google` vs `clerk`)

When you configure a Relay URL, T4 Code probes `GET https://<your-relay>/.well-known/t4-relay-auth`:

- If the endpoint returns `mode: "relay-google"`, Desktop, Web, Mobile, and CLI automatically switch to **native Relay Google OAuth** (OAuth 2.0 + PKCE + rotating long-lived refresh sessions stored in your own PostgreSQL database). No Clerk account or publishable key is needed.
- Otherwise, clients fall back to Clerk mode when a Clerk publishable key is configured.

### Control plane vs. data plane

The Relay is **not** on the hot path for normal chat, file, or terminal traffic:

1. The Relay handles account login, environment registration, peer discovery, short-lived credential minting, and optional managed Cloudflare Tunnel provisioning.
2. When connecting to a published environment, clients always race direct routes first (LAN, Tailscale, or your custom public HTTPS endpoint with a 1500 ms direct-route head start) and only fall back to the managed tunnel when direct routes fail.

---

## 3. Deploying Your Own Standalone T4 Relay

The standalone Node.js Relay server lives in [`infra/relay/src/standalone.ts`](../infra/relay/src/standalone.ts) and runs on any VPS or container host with Node.js 24+ and PostgreSQL 15+ behind an HTTPS reverse proxy (Caddy, Nginx, Cloudflare, etc.).

### Step 1: Create a Google OAuth 2.0 Web Client

In Google Cloud Console (**APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**):

1. Add the **Authorized redirect URI**:
   ```text
   https://<your-relay-domain>/v1/t4/auth/google/callback
   ```
2. Copy the generated **Client ID** and **Client Secret**.

Client callback URIs are validated by your Relay server itself (not Google):

| Client                 | `client_id`             | Callback / Flow                                                                                                                          |
| ---------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop & Web          | `t4-desktop` / `t4-web` | `<origin>/auth/t4-callback` (loopback `127.0.0.1` / `localhost` always allowed; add extra web origins via `T4_AUTH_ALLOWED_WEB_ORIGINS`) |
| Mobile (iOS / Android) | `t4-mobile`             | `t4code://auth/callback` (native deep link)                                                                                              |
| Headless CLI           | `t4-cli`                | OAuth Device Authorization Flow (`/v1/t4/auth/device` & `/v1/t4/auth/device/verify`)                                                     |

### Step 2: Configure Relay Environment Variables

Create an `.env` file for the standalone Relay process:

```dotenv
# Core server & PostgreSQL
HOST=127.0.0.1
PORT=8787
DATABASE_URL=postgres://t4relay:strong-password@127.0.0.1:5432/t4relay
RELAY_PUBLIC_ORIGIN=https://relay.example.com
RELAY_STATE_DIR=/var/lib/t4-relay

# Native Relay Google OAuth (no Clerk required)
T4_AUTH_DISABLE_CLERK=true
T4_AUTH_GOOGLE_CLIENT_ID=<your-google-client-id>
T4_AUTH_GOOGLE_CLIENT_SECRET=<your-google-client-secret>

# Access control (recommended for personal/private deployments)
T4_AUTH_ALLOW_PUBLIC_SIGNUP=false
T4_AUTH_ALLOWED_EMAILS=you@example.com

# Optional: map multiple emails or migrate existing Clerk user IDs to one canonical account
# T4_AUTH_IDENTITY_MAP=you@example.com=user_canonical_id,alt@example.com=user_canonical_id

# Optional: allow extra non-loopback web origins for browser sign-in
# T4_AUTH_ALLOWED_WEB_ORIGINS=https://app.example.com

# Optional: session lifetimes (defaults shown)
T4_AUTH_SESSION_IDLE_DAYS=180
T4_AUTH_SESSION_MAX_DAYS=365
T4_AUTH_ACCESS_TOKEN_SECONDS=900

# Optional: proxy Google token exchange when your Relay host cannot reach oauth2.googleapis.com directly
# T4_AUTH_GOOGLE_TOKEN_URL=https://google-token-proxy.example.com/token
# T4_AUTH_GOOGLE_PROXY_SECRET=<shared-secret>

# Optional: Cloudflare managed fallback tunnels
# CLOUDFLARE_API_TOKEN=<token-with-tunnel-and-dns-edit>
# CLOUDFLARE_ACCOUNT_ID=<account-id>
# RELAY_TUNNEL_ZONE_NAME=example.com
# RELAY_TUNNEL_ZONE_ID=<zone-id>
# RELAY_TUNNEL_NAMESPACE=t4
```

### Step 3: Start & Verify

On startup, `infra/relay/src/standalone.ts` automatically applies PostgreSQL migrations (from `infra/relay/migrations/postgres` and `0001_t4_relay_auth_initial`).

Verify discovery over HTTPS:

```bash
curl -fsS https://relay.example.com/.well-known/t4-relay-auth
```

A healthy `relay-google` Relay returns JSON with `"mode": "relay-google"`, `"provider": "google"`, and the `/v1/t4/auth/*` endpoints.

### Unifying multiple emails or migrating from Clerk (`T4_AUTH_IDENTITY_MAP`)

Host servers authorize incoming peer requests by verifying that the caller's Relay subject (`sub`) matches the host's `linkedCloudUserId`. If you:

- sign in with two different Google emails on different devices, or
- previously linked machines using Clerk and are migrating to `relay-google`,

set `T4_AUTH_IDENTITY_MAP` on the Relay:

```dotenv
T4_AUTH_IDENTITY_MAP=primary@example.com=user_existing_id,secondary@example.com=user_existing_id
```

Both emails then mint tokens under the exact same canonical user ID, so all existing linked machines stay authorized without re-linking.

---

## 4. Connecting Clients to Your Relay

You can switch any client to your self-hosted Relay **at runtime** (without rebuilding from source):

### Desktop & Web

1. Open **Settings → Environments** (or click the **T4 Connect** account row in the sidebar).
2. Enter your Relay server URL (`https://relay.example.com`) and save. T4 Code automatically probes `/.well-known/t4-relay-auth` and switches to **Google** sign-in.
3. Click **Continue with Google** to sign in.
4. Click **Publish** to register this machine, then connect to any other machines published under the same account.

### Mobile (iOS / Android)

1. Open **Settings → T4 Connect**.
2. Enter your Relay server URL (`https://relay.example.com`) and tap **Save Relay URL**.
3. Tap **Continue with Google** (opens native ASWebAuthenticationSession / system browser and returns via `t4code://auth/callback`).
4. Published environments appear automatically in the **Environments** list.

### Headless Linux / Remote Server CLI

Point the server or CLI at your Relay via `T3CODE_RELAY_URL` and complete the OAuth Device Flow:

```bash
export T3CODE_RELAY_URL="https://relay.example.com"
t3 connect login      # Prints a verification URL and one-time code
t3 connect publish    # Publishes this machine to your Relay account
t3 connect status     # Verifies linked account, relay URL, and endpoints
```

Other useful CLI commands:

- `t3 connect link` — link the current environment without publishing a managed tunnel
- `t3 connect unlink` — unlink this environment from T4 Connect
- `t3 connect logout` — sign out locally

### Building from source pinned to your own Relay (optional)

If you want your own custom builds to default directly to your Relay URL with Clerk disabled:

```bash
export T3CODE_RELAY_URL="https://relay.example.com"
export T4_AUTH_DISABLE_CLERK="1"

vp run dist:desktop:dmg:arm64   # macOS Apple Silicon (.dmg)
vp run dist:desktop:win:x64     # Windows x64 (.exe)
```

---

## 5. Session Management & Troubleshooting

- **Viewing or revoking active sessions**: Open the **T4 Connect** account modal on Desktop/Web (or **Settings → T4 Connect** on Mobile) to inspect active sessions and sign out individual devices remotely (`/v1/t4/auth/sessions`).
- **`401 Unauthorized` when connecting to another published machine**: Both devices must resolve to the same canonical Relay user ID. Verify you signed in with the same email (or mapped both emails to the same ID via `T4_AUTH_IDENTITY_MAP`), then sign out and back in if you recently changed the mapping.
- **`redirect_uri is not allowed` on Web**: Loopback origins (`http://127.0.0.1:*`, `http://localhost:*`) are always allowed. If you serve the web UI from a custom HTTPS domain, add that exact origin to `T4_AUTH_ALLOWED_WEB_ORIGINS` on the Relay.
- **Direct connection vs. Tunnel fallback**: If you have Tailscale or a public HTTPS reverse proxy configured on a machine, T4 Code prefers the direct route automatically and only uses the Relay's managed tunnel when direct routes do not respond within the head-start window.
- **Want Cloudflare Workers + Clerk instead?** See [`infra/relay/README.md`](../infra/relay/README.md) and [`docs/operations/02_connect-setup.md`](./operations/02_connect-setup.md) for the upstream Alchemy/Clerk deployment flow.
