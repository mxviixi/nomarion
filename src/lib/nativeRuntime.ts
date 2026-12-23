import { Capacitor, registerPlugin } from "@capacitor/core";

type ListenerHandle = { remove: () => Promise<void> };

type SecureStoragePlugin = {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
};

type NativeRuntimePlugin = {
  addListener(
    event: "appStateChange",
    listener: (event: { isActive: boolean }) => void,
  ): Promise<ListenerHandle>;
  addListener(
    event: "appUrlOpen",
    listener: (event: { url: string }) => void,
  ): Promise<ListenerHandle>;
  getLaunchUrl(): Promise<{ url: string | null }>;
};

const secureStorage = registerPlugin<SecureStoragePlugin>(
  "NomarionSecureStorage",
);
export const nativeRuntime = registerPlugin<NativeRuntimePlugin>(
  "NomarionNativeRuntime",
);

export const isConnectedNativeBuild =
  import.meta.env.MODE === "ios-prerelease" &&
  Capacitor.getPlatform() === "ios";

export const nativeAuthStorage = isConnectedNativeBuild
  ? {
      async getItem(key: string) {
        return (await secureStorage.get({ key })).value;
      },
      async setItem(key: string, value: string) {
        await secureStorage.set({ key, value });
      },
      async removeItem(key: string) {
        await secureStorage.remove({ key });
      },
    }
  : undefined;
