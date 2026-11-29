import { env } from "@/server/env";
import { MockImageProvider, MockTextProvider, MockTtsProvider, MockVideoProvider } from "./mock";
import { realProviders } from "./real";
import { resolveTtsProvider } from "./ttsResolver";
import { resolveVideoProvider } from "./videoResolver";
import type { ImageProvider, TextProvider, TtsProvider, VideoProvider } from "./types";

export type TextProviderName = keyof typeof realProviders.text;
export type ImageProviderName = keyof typeof realProviders.image;
export type VideoProviderName = keyof typeof realProviders.video | "mock";
export type TtsProviderName = keyof typeof realProviders.tts | "mock";

let mocks:
  | { text: TextProvider; image: ImageProvider; video: VideoProvider; tts: TtsProvider }
  | undefined;
function mockSet() {
  mocks ??= {
    text: new MockTextProvider(),
    image: new MockImageProvider(),
    video: new MockVideoProvider(),
    tts: new MockTtsProvider(),
  };
  return mocks;
}

/** Resolve a provider; MOCK_MODE=true always returns the offline mock. */
export const providers = {
  text(name: TextProviderName = "gemini"): TextProvider {
    return env().MOCK_MODE ? mockSet().text : realProviders.text[name];
  },
  image(name: ImageProviderName = "gemini"): ImageProvider {
    return env().MOCK_MODE ? mockSet().image : realProviders.image[name];
  },
  video(name?: VideoProviderName): VideoProvider {
    return resolveVideoProvider({ explicitProvider: name });
  },
  tts(name?: TtsProviderName): TtsProvider {
    return resolveTtsProvider({ explicitProvider: name });
  },
};
