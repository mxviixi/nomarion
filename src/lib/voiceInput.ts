import { useCallback, useEffect, useRef, useState } from "react";
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";

export type VoiceInputStatus =
  "checking" | "unavailable" | "idle" | "recording" | "stopping";

type NativeAvailability = {
  available: boolean;
  reason?: string;
};

type TranscriptEvent = {
  sessionId: string;
  transcript: string;
  final: boolean;
};

interface NativeVoiceInputPlugin {
  availability(options: { locale: string }): Promise<NativeAvailability>;
  start(options: { locale: string; sessionId: string }): Promise<void>;
  stop(options: { sessionId: string }): Promise<void>;
  cancel(options?: { sessionId?: string }): Promise<void>;
  addListener(
    eventName: "transcript",
    listener: (event: TranscriptEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "interrupted",
    listener: (event: { sessionId: string; reason: string }) => void,
  ): Promise<PluginListenerHandle>;
}

type BrowserSpeechResult = {
  isFinal: boolean;
  0: { transcript: string };
};

type BrowserSpeechEvent = Event & {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechResult>;
};

interface LocalSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  processLocally: boolean;
  onend: (() => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onresult: ((event: BrowserSpeechEvent) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type LocalSpeechRecognitionConstructor = {
  new (): LocalSpeechRecognition;
  available?: (options: {
    langs: string[];
    processLocally: true;
  }) => Promise<"available" | "downloadable" | "downloading" | "unavailable">;
};

declare global {
  interface Window {
    SpeechRecognition?: LocalSpeechRecognitionConstructor;
    webkitSpeechRecognition?: LocalSpeechRecognitionConstructor;
  }
}

const nativeVoiceInput =
  registerPlugin<NativeVoiceInputPlugin>("NomarionVoiceInput");

function browserConstructor(): LocalSpeechRecognitionConstructor | undefined {
  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

async function browserLocalRecognitionAvailable(locale: string) {
  const SpeechRecognition = browserConstructor();
  if (
    !SpeechRecognition ||
    !("processLocally" in SpeechRecognition.prototype)
  ) {
    return false;
  }
  if (!SpeechRecognition.available) return false;
  try {
    return (
      (await SpeechRecognition.available({
        langs: [locale],
        processLocally: true,
      })) === "available"
    );
  } catch {
    return false;
  }
}

export type UseVoiceInputOptions = {
  /** Changing this value discards any active capture and in-memory transcript. */
  sessionKey: string;
  locale?: string;
  onTranscript: (transcript: string) => void;
};

export function useVoiceInput({
  sessionKey,
  locale = navigator.language || "en-US",
  onTranscript,
}: UseVoiceInputOptions) {
  const [status, setStatus] = useState<VoiceInputStatus>("checking");
  const [message, setMessage] = useState("");
  const browserRecognition = useRef<LocalSpeechRecognition | null>(null);
  const activeSessionId = useRef<string | null>(null);
  const transcript = useRef("");
  const mounted = useRef(true);
  const generation = useRef(0);
  const onTranscriptRef = useRef(onTranscript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const cancel = useCallback(async () => {
    const updateState = mounted.current;
    generation.current += 1;
    transcript.current = "";
    const sessionId = activeSessionId.current;
    activeSessionId.current = null;
    const recognition = browserRecognition.current;
    browserRecognition.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
    }
    recognition?.abort();
    if (Capacitor.getPlatform() === "ios") {
      await nativeVoiceInput
        .cancel({ sessionId: sessionId ?? undefined })
        .catch(() => undefined);
    }
    if (updateState && mounted.current)
      setStatus((current) => (current === "unavailable" ? current : "idle"));
  }, []);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    const checkGeneration = ++generation.current;
    setStatus("checking");
    setMessage("");

    const check = async () => {
      const result =
        Capacitor.getPlatform() === "ios"
          ? await nativeVoiceInput.availability({ locale }).catch(() => ({
              available: false,
              reason: "Voice input is unavailable on this device.",
            }))
          : {
              available: await browserLocalRecognitionAvailable(locale),
              reason:
                "Private voice input is unavailable here. You can keep typing.",
            };
      if (disposed || generation.current !== checkGeneration) return;
      setStatus(result.available ? "idle" : "unavailable");
      setMessage(
        result.available
          ? ""
          : (result.reason ?? "Voice input is unavailable."),
      );
    };
    void check();

    return () => {
      disposed = true;
      mounted.current = false;
      void cancel();
    };
  }, [cancel, locale, sessionKey]);

  useEffect(() => {
    const interrupt = () => {
      if (document.visibilityState === "hidden") void cancel();
    };
    document.addEventListener("visibilitychange", interrupt);
    window.addEventListener("pagehide", interrupt);
    return () => {
      document.removeEventListener("visibilitychange", interrupt);
      window.removeEventListener("pagehide", interrupt);
    };
  }, [cancel]);

  useEffect(() => {
    if (Capacitor.getPlatform() !== "ios") return;
    let disposed = false;
    let transcriptHandle: PluginListenerHandle | undefined;
    let interruptionHandle: PluginListenerHandle | undefined;
    void nativeVoiceInput
      .addListener("transcript", (event) => {
        if (!mounted.current || event.sessionId !== activeSessionId.current)
          return;
        transcript.current = event.transcript;
        onTranscriptRef.current(event.transcript);
        if (event.final) {
          activeSessionId.current = null;
          setStatus("idle");
        }
      })
      .then((handle) => {
        if (disposed) void handle.remove();
        else transcriptHandle = handle;
      });
    void nativeVoiceInput
      .addListener("interrupted", (event) => {
        if (!mounted.current || event.sessionId !== activeSessionId.current)
          return;
        activeSessionId.current = null;
        setMessage(
          event.reason ||
            "Recording was interrupted. The partial transcript remains available to review or discard.",
        );
        setStatus("idle");
      })
      .then((handle) => {
        if (disposed) void handle.remove();
        else interruptionHandle = handle;
      });
    return () => {
      disposed = true;
      void transcriptHandle?.remove();
      void interruptionHandle?.remove();
    };
  }, []);

  const start = useCallback(async () => {
    if (status !== "idle") return;
    transcript.current = "";
    const startGeneration = ++generation.current;
    const sessionId = crypto.randomUUID();
    activeSessionId.current = sessionId;
    setMessage("");
    setStatus("recording");
    if (Capacitor.getPlatform() === "ios") {
      try {
        await nativeVoiceInput.start({ locale, sessionId });
        if (!mounted.current || generation.current !== startGeneration) {
          await nativeVoiceInput.cancel({ sessionId }).catch(() => undefined);
        }
      } catch (error) {
        if (!mounted.current || generation.current !== startGeneration) return;
        activeSessionId.current = null;
        setStatus("idle");
        setMessage(
          error instanceof Error
            ? error.message
            : "Could not start private voice input.",
        );
      }
      return;
    }

    const SpeechRecognition = browserConstructor();
    if (!SpeechRecognition) return;
    const recognition = new SpeechRecognition();
    browserRecognition.current = recognition;
    recognition.lang = locale;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.processLocally = true;
    recognition.onresult = (event) => {
      if (
        !mounted.current ||
        generation.current !== startGeneration ||
        activeSessionId.current !== sessionId
      )
        return;
      let value = "";
      for (let index = 0; index < event.results.length; index += 1) {
        value += event.results[index][0]?.transcript ?? "";
      }
      transcript.current = value.trim();
      onTranscriptRef.current(transcript.current);
    };
    recognition.onerror = () => {
      if (!mounted.current || generation.current !== startGeneration) return;
      activeSessionId.current = null;
      browserRecognition.current = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      generation.current += 1;
      setStatus("idle");
      setMessage(
        "Private voice input stopped. Review the transcript or keep typing.",
      );
    };
    recognition.onend = () => {
      if (!mounted.current || generation.current !== startGeneration) return;
      activeSessionId.current = null;
      browserRecognition.current = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      generation.current += 1;
      setStatus("idle");
    };
    try {
      recognition.start();
    } catch {
      browserRecognition.current = null;
      activeSessionId.current = null;
      setStatus("idle");
      setMessage("Private voice input could not start. You can keep typing.");
    }
  }, [locale, status]);

  const stop = useCallback(async () => {
    if (status !== "recording") return;
    setStatus("stopping");
    if (Capacitor.getPlatform() === "ios") {
      const sessionId = activeSessionId.current;
      if (!sessionId) {
        setStatus("idle");
        return;
      }
      await nativeVoiceInput.stop({ sessionId }).catch(() => {
        setMessage("Voice input stopped before transcription finished.");
        activeSessionId.current = null;
        setStatus("idle");
      });
    } else {
      browserRecognition.current?.stop();
    }
  }, [status]);

  const discard = useCallback(async () => {
    await cancel();
    onTranscriptRef.current("");
    if (mounted.current) setMessage("Voice draft discarded.");
  }, [cancel]);

  return { status, message, start, stop, cancel, discard };
}
