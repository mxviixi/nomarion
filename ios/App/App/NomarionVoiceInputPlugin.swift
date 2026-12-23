import AVFoundation
import Capacitor
import Speech

@objc(NomarionVoiceInputPlugin)
final class NomarionVoiceInputPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NomarionVoiceInputPlugin"
    let jsName = "NomarionVoiceInput"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "availability", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise)
    ]

    private let audioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var interruptionObserver: NSObjectProtocol?
    private var resignObserver: NSObjectProtocol?
    private var transcript = ""
    private var generation = 0
    private var activeSessionId: String?
    private var tapInstalled = false

    override func load() {
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.interrupt(reason: "Recording was interrupted. Review the transcript before sending.")
        }
        resignObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.interrupt(reason: "Recording stopped when the app became inactive. Review the transcript before sending.")
        }
    }

    deinit {
        if let interruptionObserver { NotificationCenter.default.removeObserver(interruptionObserver) }
        if let resignObserver { NotificationCenter.default.removeObserver(resignObserver) }
        cleanup(cancelTask: true)
    }

    @objc func availability(_ call: CAPPluginCall) {
        let locale = Locale(identifier: call.getString("locale") ?? Locale.current.identifier)
        guard let recognizer = SFSpeechRecognizer(locale: locale),
              recognizer.isAvailable,
              recognizer.supportsOnDeviceRecognition else {
            call.resolve([
                "available": false,
                "reason": "On-device voice input is unavailable for this language or device. You can keep typing."
            ])
            return
        }
        call.resolve(["available": true])
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let sessionId = call.getString("sessionId"), !sessionId.isEmpty else {
            call.reject("A voice session identifier is required.")
            return
        }
        guard recognitionTask == nil, !audioEngine.isRunning else {
            call.reject("Voice input is already running.")
            return
        }
        generation += 1
        let startGeneration = generation
        activeSessionId = sessionId
        requestPermissions { [weak self] allowed in
            guard let self else { return }
            DispatchQueue.main.async {
                guard self.generation == startGeneration,
                      self.activeSessionId == sessionId else {
                    call.reject("Voice input was cancelled.")
                    return
                }
                guard allowed else {
                    self.activeSessionId = nil
                    call.reject("Microphone and Speech Recognition permission are required for private voice input.")
                    return
                }
                do {
                    try self.beginRecognition(
                        localeIdentifier: call.getString("locale") ?? Locale.current.identifier,
                        sessionId: sessionId,
                        generation: startGeneration
                    )
                    call.resolve()
                } catch {
                    self.cleanup(cancelTask: true)
                    call.reject("Private voice input could not start.")
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        guard call.getString("sessionId") == activeSessionId else {
            call.resolve()
            return
        }
        guard recognitionTask != nil || audioEngine.isRunning else {
            call.resolve()
            return
        }
        stopAudioInput()
        recognitionRequest?.endAudio()
        call.resolve()
    }

    @objc func cancel(_ call: CAPPluginCall) {
        if let requestedSession = call.getString("sessionId"),
           let activeSessionId,
           requestedSession != activeSessionId {
            call.resolve()
            return
        }
        generation += 1
        cleanup(cancelTask: true)
        activeSessionId = nil
        transcript = ""
        call.resolve()
    }

    private func requestPermissions(completion: @escaping (Bool) -> Void) {
        SFSpeechRecognizer.requestAuthorization { speechStatus in
            guard speechStatus == .authorized else {
                completion(false)
                return
            }
            AVAudioSession.sharedInstance().requestRecordPermission { microphoneAllowed in
                completion(microphoneAllowed)
            }
        }
    }

    private func beginRecognition(
        localeIdentifier: String,
        sessionId: String,
        generation startGeneration: Int
    ) throws {
        let locale = Locale(identifier: localeIdentifier)
        guard let recognizer = SFSpeechRecognizer(locale: locale),
              recognizer.isAvailable,
              recognizer.supportsOnDeviceRecognition else {
            throw VoiceInputError.onDeviceUnavailable
        }

        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: [.duckOthers])
        try session.setActive(true, options: .notifyOthersOnDeactivation)

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        recognitionRequest = request
        transcript = ""

        recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self,
                  self.generation == startGeneration,
                  self.activeSessionId == sessionId else { return }
            if let result {
                self.transcript = result.bestTranscription.formattedString
                self.notifyListeners("transcript", data: [
                    "transcript": self.transcript,
                    "sessionId": sessionId,
                    "final": result.isFinal
                ])
                if result.isFinal {
                    self.cleanup(cancelTask: false)
                    self.activeSessionId = nil
                }
            } else if error != nil {
                self.cleanup(cancelTask: false)
                self.activeSessionId = nil
                self.notifyListeners("interrupted", data: [
                    "sessionId": sessionId,
                    "reason": "Voice input stopped before transcription finished. Review the transcript before sending."
                ])
            }
        }

        let inputNode = audioEngine.inputNode
        let format = inputNode.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw VoiceInputError.audioUnavailable
        }
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            request.append(buffer)
        }
        tapInstalled = true
        audioEngine.prepare()
        try audioEngine.start()
    }

    private func interrupt(reason: String) {
        guard recognitionTask != nil || audioEngine.isRunning else { return }
        let sessionId = activeSessionId ?? ""
        generation += 1
        cleanup(cancelTask: true)
        activeSessionId = nil
        notifyListeners("interrupted", data: ["sessionId": sessionId, "reason": reason])
    }

    private func stopAudioInput() {
        if audioEngine.isRunning { audioEngine.stop() }
        if tapInstalled {
            audioEngine.inputNode.removeTap(onBus: 0)
            tapInstalled = false
        }
    }

    private func cleanup(cancelTask: Bool) {
        stopAudioInput()
        if cancelTask { recognitionTask?.cancel() }
        recognitionTask = nil
        recognitionRequest = nil
        try? AVAudioSession.sharedInstance().setActive(
            false,
            options: .notifyOthersOnDeactivation
        )
    }
}

private enum VoiceInputError: Error {
    case onDeviceUnavailable
    case audioUnavailable
}
