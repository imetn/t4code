import {
  directoryStore,
  googleDirectoryClient,
  googleDirectoryScope,
} from "@t3tools/client-runtime/t4/google-directory";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

function resolveDirectory() {
  const config = Constants.expoConfig?.extra?.googleDirectory as
    | { iosClientId?: string; webClientId?: string }
    | undefined;
  const id = Platform.OS === "ios" ? config?.iosClientId : config?.webClientId;
  if (typeof id !== "string" || !id.trim()) return null;
  const key = "t4_drive_" + id;
  let configured = false;
  async function native() {
    const { GoogleSignin } = await import("@react-native-google-signin/google-signin");
    if (!configured) {
      GoogleSignin.configure({
        ...(Platform.OS === "ios" ? { iosClientId: id } : { webClientId: id }),
        scopes: [googleDirectoryScope],
      });
      configured = true;
    }
    return GoogleSignin;
  }
  return directoryStore(
    googleDirectoryClient({
      async token(interactive) {
        if (!interactive && !(await SecureStore.getItemAsync(key))) return null;
        const google = await native();
        if (interactive) await google.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const result = interactive ? await google.signIn() : await google.signInSilently();
        if (result.type !== "success") return null;
        if (!result.data.scopes.includes(googleDirectoryScope)) {
          if (!interactive) return null;
          const granted = await google.addScopes({ scopes: [googleDirectoryScope] });
          if (granted?.type !== "success" || !granted.data.scopes.includes(googleDirectoryScope))
            return null;
        }
        const { accessToken } = await google.getTokens();
        if (interactive) await SecureStore.setItemAsync(key, "enabled");
        return accessToken;
      },
      async signOut() {
        await SecureStore.deleteItemAsync(key);
        await (await native()).signOut();
      },
    }),
  );
}
export const mobileDirectory = resolveDirectory();
