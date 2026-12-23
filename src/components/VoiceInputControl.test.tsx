import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRef, useState } from "react";
import { VoiceInputControl } from "./VoiceInputControl";

const runtime = vi.hoisted(() => ({ platform: "web" }));
const native = vi.hoisted(() => ({
  availability: vi.fn(async () => ({ available: true })),
  start: vi.fn(async () => undefined),
  stop: vi.fn(async () => undefined),
  cancel: vi.fn(async () => undefined),
  addListener: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => runtime.platform },
  registerPlugin: () => native,
}));

type ResultHandler = (event: {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}) => void;

class LocalRecognition extends EventTarget {
  static instances: LocalRecognition[] = [];
  static available = vi.fn(async () => "available" as const);
  processLocally = false;
  continuous = false;
  interimResults = false;
  lang = "";
  maxAlternatives = 0;
  onend: (() => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onresult: ResultHandler | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    super();
    LocalRecognition.instances.push(this);
  }

  emit(transcript: string) {
    this.onresult?.({
      resultIndex: 0,
      results: [{ 0: { transcript }, isFinal: false }],
    });
  }
}
Object.defineProperty(LocalRecognition.prototype, "processLocally", {
  configurable: true,
  writable: true,
  value: false,
});

afterEach(() => {
  cleanup();
  runtime.platform = "web";
  delete window.SpeechRecognition;
  delete window.webkitSpeechRecognition;
  LocalRecognition.instances = [];
  vi.clearAllMocks();
});

it("keeps typed input available when private browser recognition is unsupported", async () => {
  render(
    <VoiceInputControl sessionKey="member:house" onTranscript={vi.fn()} />,
  );
  expect(
    await screen.findByText(
      "Private voice input is unavailable here. You can keep typing.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("publishes local text without sending and exposes stop and discard", async () => {
  window.SpeechRecognition = LocalRecognition;
  const onTranscript = vi.fn();
  const onRecordingChange = vi.fn();
  render(
    <VoiceInputControl
      sessionKey="member:house"
      onTranscript={onTranscript}
      onRecordingChange={onRecordingChange}
    />,
  );
  expect(
    screen.queryByText(
      "Voice is transcribed on this device. Review before you send it to Luna.",
    ),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Discard voice draft" }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    await screen.findByRole("button", { name: "Start private voice input" }),
  );
  expect(LocalRecognition.instances[0].processLocally).toBe(true);
  LocalRecognition.instances[0].emit("schedule the inspection");
  expect(onTranscript).toHaveBeenLastCalledWith("schedule the inspection");
  expect(
    screen.getByRole("button", { name: "Stop voice input" }),
  ).toBeInTheDocument();
  expect(onRecordingChange).toHaveBeenLastCalledWith(true);

  const lateResult = LocalRecognition.instances[0].onresult;
  fireEvent.click(screen.getByRole("button", { name: "Stop voice input" }));
  expect(
    screen.getByText(/Finishing transcription on this device/),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Discard voice draft" }));
  await waitFor(() => expect(onTranscript).toHaveBeenLastCalledWith(""));
  await waitFor(() =>
    expect(onRecordingChange).toHaveBeenLastCalledWith(false),
  );
  lateResult?.({
    resultIndex: 0,
    results: [{ 0: { transcript: "late after discard" }, isFinal: true }],
  });
  expect(onTranscript).not.toHaveBeenCalledWith("late after discard");
  expect(LocalRecognition.instances[0].abort).toHaveBeenCalled();
});

it("appends voice to an existing typed draft and restores it on discard", async () => {
  window.SpeechRecognition = LocalRecognition;
  function DraftHarness() {
    const [draft, setDraft] = useState("Please also");
    const base = useRef("");
    return (
      <>
        <label>
          Message Luna
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <VoiceInputControl
          sessionKey="member:house"
          onRecordingStart={() => {
            base.current = draft;
          }}
          onTranscript={(transcript) =>
            setDraft(
              transcript
                ? `${base.current}${base.current.trim() ? " " : ""}${transcript}`
                : base.current,
            )
          }
          onDiscard={() => setDraft(base.current)}
        />
      </>
    );
  }
  render(<DraftHarness />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Start private voice input" }),
  );
  LocalRecognition.instances[0].emit("schedule the inspection");
  await waitFor(() =>
    expect(screen.getByLabelText("Message Luna")).toHaveValue(
      "Please also schedule the inspection",
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Discard voice draft" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Message Luna")).toHaveValue("Please also"),
  );
});

it("ignores late browser results after a household session switch", async () => {
  window.SpeechRecognition = LocalRecognition;
  const onTranscript = vi.fn();
  const view = render(
    <VoiceInputControl
      sessionKey="member:house-a"
      onTranscript={onTranscript}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Start private voice input" }),
  );
  const recognition = LocalRecognition.instances[0];
  const lateResult = recognition.onresult;
  view.rerender(
    <VoiceInputControl
      sessionKey="member:house-b"
      onTranscript={onTranscript}
    />,
  );
  await waitFor(() => expect(recognition.abort).toHaveBeenCalled());
  lateResult?.({
    resultIndex: 0,
    results: [{ 0: { transcript: "late private text" }, isFinal: true }],
  });
  expect(onTranscript).not.toHaveBeenCalledWith("late private text");
});

it("removes native listeners that resolve after unmount", async () => {
  runtime.platform = "ios";
  const listenerResolvers: Array<
    (handle: { remove: () => Promise<void> }) => void
  > = [];
  const remove = vi.fn(async () => undefined);
  native.addListener.mockImplementation(
    () => new Promise((resolve) => listenerResolvers.push(resolve)),
  );
  const view = render(
    <VoiceInputControl sessionKey="member:house" onTranscript={vi.fn()} />,
  );
  await waitFor(() => expect(native.addListener).toHaveBeenCalledTimes(2));
  view.unmount();
  listenerResolvers.forEach((resolve) => resolve({ remove }));
  await waitFor(() => expect(remove).toHaveBeenCalledTimes(2));
  expect(native.cancel).toHaveBeenCalled();
});
