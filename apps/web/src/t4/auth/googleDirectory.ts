import {
  directoryStore,
  googleDirectoryClient,
  googleDirectoryScope,
} from "@t3tools/client-runtime/t4/google-directory";

type GoogleOAuth = {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    include_granted_scopes: false;
    callback: (response: { access_token?: string; expires_in?: number; error?: string }) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestAccessToken(): void };
};

function identityServices() {
  const google = (window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth } } }).google;
  return google?.accounts?.oauth2;
}

// Load the Google SDK only after an explicit sign-in in a configured web build.
async function loadGoogle() {
  const ready = identityServices();
  if (ready) return ready;
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.referrerPolicy = "strict-origin";
  return new Promise<GoogleOAuth>((resolve, reject) => {
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error("Google Identity Services unavailable"));
    };
    const timer = window.setTimeout(fail, 15_000);
    script.onload = () => {
      window.clearTimeout(timer);
      const oauth = identityServices();
      if (oauth) resolve(oauth);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

function webDirectory(clientId: string) {
  // A web grant belongs to this tab. Never persist Google credentials in browser storage.
  let access: { token: string; until: number } | null = null;
  return directoryStore(
    googleDirectoryClient({
      async signOut() {
        access = null;
      },
      async token(interactive) {
        if (!interactive) return access && access.until > Date.now() ? access.token : null;
        access = null;
        const oauth = await loadGoogle();
        return new Promise<string | null>((resolve, reject) => {
          const client = oauth.initTokenClient({
            client_id: clientId,
            scope: googleDirectoryScope,
            include_granted_scopes: false,
            callback(result) {
              if (result.error === "access_denied") resolve(null);
              else if (!result.access_token || !result.expires_in)
                reject(new Error("Google authorization failed"));
              else {
                access = {
                  token: result.access_token,
                  until: Date.now() + (result.expires_in - 60) * 1000,
                };
                resolve(access.token);
              }
            },
            error_callback(error) {
              if (error.type === "popup_closed") resolve(null);
              else reject(new Error("Google popup unavailable"));
            },
          });
          client.requestAccessToken();
        });
      },
    }),
  );
}

export function resolveGoogleDirectory() {
  if (typeof window === "undefined") return null;
  const bridge = window.desktopBridge;
  if (bridge)
    return bridge.googleDirectory && !bridge.isCustomFrontend?.()
      ? directoryStore(bridge.googleDirectory)
      : null;
  const webId = import.meta.env.VITE_T4_GOOGLE_WEB_CLIENT_ID as string | undefined;
  return webId && window.isSecureContext ? webDirectory(webId) : null;
}
