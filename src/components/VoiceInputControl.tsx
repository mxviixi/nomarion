import { useEffect } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import { useVoiceInput } from "../lib/voiceInput";

type VoiceInputControlProps = {
  sessionKey: string;
  onTranscript: (transcript: string) => void;
  onRecordingChange?: (recording: boolean) => void;
  onRecordingStart?: () => void;
  onDiscard?: () => void;
  hasDraft?: boolean;
};

/**
 * Intentional push-to-talk control. Transcription only updates the editable
 * composer; its existing Send action is the sole route to Luna/cloud processing.
 */
export function VoiceInputControl({
  sessionKey,
  onTranscript,
  onRecordingChange,
  onRecordingStart,
  onDiscard,
  hasDraft = false,
}: VoiceInputControlProps) {
  const voice = useVoiceInput({ sessionKey, onTranscript });
  const recording = voice.status === "recording" || voice.status === "stopping";
  useEffect(() => {
    onRecordingChange?.(recording);
    return () => onRecordingChange?.(false);
  }, [onRecordingChange, recording]);

  if (voice.status === "checking") return null;
  if (voice.status === "unavailable") {
    return <span className="ai-voice-status">{voice.message}</span>;
  }

  const statusMessage =
    voice.status === "stopping"
      ? "Finishing transcription on this device… You can discard if it does not finish."
      : voice.status === "recording"
        ? "Listening on this device… Stop to review, then Send to Luna for cloud processing."
        : voice.message;

  return (
    <div
      className={statusMessage ? "ai-voice-input has-status" : "ai-voice-input"}
    >
      <button
        type="button"
        className={
          recording ? "ai-voice-button is-recording" : "ai-voice-button"
        }
        aria-label={
          recording ? "Stop voice input" : "Start private voice input"
        }
        aria-pressed={recording}
        disabled={voice.status === "stopping"}
        onClick={() => {
          if (recording) void voice.stop();
          else {
            onRecordingStart?.();
            void voice.start();
          }
        }}
      >
        {recording ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
      </button>
      {(recording || hasDraft) && (
        <button
          type="button"
          className="ai-voice-discard"
          aria-label="Discard voice draft"
          onClick={() => {
            onDiscard?.();
            void voice.discard();
          }}
        >
          <Trash2 aria-hidden="true" />
        </button>
      )}
      {statusMessage && (
        <span className="ai-voice-status" aria-live="polite">
          {statusMessage}
        </span>
      )}
    </div>
  );
}
