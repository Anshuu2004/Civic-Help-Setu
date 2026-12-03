import { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Languages,
  ArrowRight,
  Sparkles,
  AlertCircle,
  X,
  Search,
  ShieldCheck,
  Info,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  SUPPORTED_VOICE_LANGUAGES,
  resolveMultilingualVoiceQuery,
  generateSpokenServiceSummary,
  speakTextAloud,
  stopSpeaking,
} from '../../services/multilingualVoiceNavigationService';
import {
  VOICE_PERMISSION_EXPLANATION,
  VOICE_LIMITATIONS_NOTICE,
  readVoiceConsent,
  writeVoiceConsent,
  queryMicrophonePermission,
  classifyRecognitionError,
  extractSpeechTranscript,
} from '../../utils/voiceSearch';

export default function MultilingualVoiceNavigationModal({ isOpen, onClose }) {
  const [selectedLanguage, setSelectedLanguage] = useState('hi-IN');
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingServiceId, setSpeakingServiceId] = useState(null);
  const [recognitionError, setRecognitionError] = useState('');
  const [hasConsent, setHasConsent] = useState(() => readVoiceConsent());
  const [showConsentPrompt, setShowConsentPrompt] = useState(false);
  const [showLimitations, setShowLimitations] = useState(false);

  const recognitionRef = useRef(null);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort?.();
        } catch {
          // Ignore
        }
      }
      stopSpeaking();
    };
  }, []);

  if (!isOpen) return null;

  const results = resolveMultilingualVoiceQuery(transcript, selectedLanguage);

  const beginListening = () => {
    setRecognitionError('');
    setShowConsentPrompt(false);
    const SpeechRecognition =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : null;

    if (!SpeechRecognition) {
      setRecognitionError(classifyRecognitionError('unsupported').message);
      return;
    }

    let gotTranscript = false;
    let hadError = false;
    let stoppedManually = false;

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = selectedLanguage;
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        const extracted = extractSpeechTranscript(event);
        if (!extracted.isEmpty) {
          gotTranscript = true;
          setTranscript(extracted.transcript);
        } else if (extracted.isFinal && !gotTranscript) {
          setRecognitionError(classifyRecognitionError('no-speech').message);
        }
      };

      recognition.onerror = (event) => {
        hadError = true;
        setIsListening(false);
        setRecognitionError(classifyRecognitionError(event?.error).message);
      };

      recognition.onend = () => {
        setIsListening(false);
        if (!gotTranscript && !hadError && !stoppedManually) {
          setRecognitionError(classifyRecognitionError('no-speech').message);
        }
      };

      recognition._markManualStop = () => {
        stoppedManually = true;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setRecognitionError('Failed to initialize microphone. Please check browser settings or type manually.');
      setIsListening(false);
    }
  };

  const startListening = async () => {
    setRecognitionError('');
    const SpeechRecognition =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : null;

    if (!SpeechRecognition) {
      setRecognitionError(classifyRecognitionError('unsupported').message);
      return;
    }

    const perm = await queryMicrophonePermission();
    if (perm.state === 'denied') {
      setRecognitionError(classifyRecognitionError('not-allowed').message);
      return;
    }

    if (!hasConsent) {
      setShowConsentPrompt(true);
      return;
    }

    beginListening();
  };

  const confirmConsentAndStart = () => {
    writeVoiceConsent(true);
    setHasConsent(true);
    beginListening();
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current._markManualStop?.();
        recognitionRef.current.stop();
      } catch {
        // Safe ignore
      }
    }
    setIsListening(false);
  };

  const handleToggleListening = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  const handleSpeakService = (service) => {
    if (isSpeaking && speakingServiceId === service.id) {
      stopSpeaking();
      setIsSpeaking(false);
      setSpeakingServiceId(null);
      return;
    }

    const spokenText = generateSpokenServiceSummary(service, selectedLanguage);
    setIsSpeaking(true);
    setSpeakingServiceId(service.id);

    speakTextAloud(spokenText, selectedLanguage, () => {
      setIsSpeaking(false);
      setSpeakingServiceId(null);
    });
  };

  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        backgroundColor: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(4px)',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-nav-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (isListening) stopListening();
          else onClose();
        }
      }}
    >
      <div
        className="modal-container w-full max-w-2xl rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface, #ffffff)',
          color: 'var(--text-primary, #0f172a)',
          border: '1px solid var(--border-color, #e2e8f0)',
        }}
      >
        {/* Header */}
        <div
          className="px-6 py-4 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--border-color, #e2e8f0)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="p-2.5 rounded-xl"
              style={{
                backgroundColor: 'rgba(14, 165, 233, 0.1)',
                color: '#0284c7',
              }}
            >
              <Mic size={22} />
            </div>
            <div>
              <h2 id="voice-nav-title" className="text-base font-bold">
                Multilingual Voice Navigation & Service Discovery
              </h2>
              <p
                className="text-xs"
                style={{ color: 'var(--text-secondary, #64748b)' }}
              >
                Speak in your regional language to discover services and hear key details read aloud
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg hover:bg-slate-100 transition-colors"
            style={{ color: 'var(--text-secondary, #64748b)' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Language Selector Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border bg-slate-50">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Languages size={16} className="text-blue-600" />
              <span>Select Spoken Language:</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label="Select Spoken Language"
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value)}
                disabled={isListening}
                className="text-xs p-2 rounded-lg border bg-white border-slate-300 font-medium text-slate-800"
              >
                {SUPPORTED_VOICE_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowLimitations((prev) => !prev)}
                aria-expanded={showLimitations}
                className="text-xs px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium flex items-center gap-1 hover:bg-slate-100"
              >
                <Info size={14} aria-hidden="true" />
                <span>Limits</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs leading-relaxed text-slate-700">
            <p className="m-0">
              Voice navigation turns your speech into a search for civic services and can read key guide details aloud. Supported languages: {SUPPORTED_VOICE_LANGUAGES.map((language) => language.name).join(', ')}.
            </p>
            <p className="mb-0 mt-2">
              You can type instead at any time. Microphone access is only requested after you choose Start and confirm; browser speech recognition may process audio through your browser provider.
            </p>
          </div>

          {showLimitations && (
            <div className="p-3.5 rounded-xl border bg-slate-50 text-xs text-slate-700 space-y-1.5">
              <div className="font-bold text-slate-900">{VOICE_LIMITATIONS_NOTICE.title}</div>
              <p>{VOICE_LIMITATIONS_NOTICE.summary}</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-600">
                {VOICE_LIMITATIONS_NOTICE.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {showConsentPrompt && (
            <div
              role="region"
              aria-label={VOICE_PERMISSION_EXPLANATION.title}
              className="p-4 rounded-xl border border-sky-200 bg-sky-50 space-y-2"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <ShieldCheck size={16} className="text-sky-600" aria-hidden="true" />
                <span>{VOICE_PERMISSION_EXPLANATION.title}</span>
              </div>
              <p className="text-xs text-slate-700">{VOICE_PERMISSION_EXPLANATION.summary}</p>
              <p className="text-[11px] text-slate-600">{VOICE_PERMISSION_EXPLANATION.browserDisclosure}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={confirmConsentAndStart}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700"
                >
                  {VOICE_PERMISSION_EXPLANATION.confirmLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setShowConsentPrompt(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100"
                >
                  {VOICE_PERMISSION_EXPLANATION.cancelLabel}
                </button>
              </div>
            </div>
          )}

          {/* Voice Microphone Center Section */}
          <div className="flex flex-col items-center justify-center p-6 rounded-2xl border text-center space-y-3 bg-gradient-to-b from-slate-50 to-white">
            <button
              type="button"
              onClick={handleToggleListening}
              aria-pressed={isListening}
              className={`w-20 h-20 rounded-full flex items-center justify-center transition-all shadow-lg ${
                isListening
                  ? 'bg-red-500 text-white animate-pulse ring-8 ring-red-200'
                  : 'bg-blue-600 text-white hover:bg-blue-700 hover:scale-105'
              }`}
              aria-label={isListening ? 'Stop listening' : 'Start voice search'}
            >
              {isListening ? <MicOff size={32} /> : <Mic size={32} />}
            </button>

            <span className="text-xs font-bold text-slate-700" role="status" aria-live="polite">
              {isListening
                ? 'Listening... Speak clearly, then review your text below'
                : 'Tap to speak your civic requirement'}
            </span>
            <p className="text-[11px] text-slate-500 max-w-sm">
              e.g. "राशन कार्ड बनवाना है" or "car driving license" or "ভোটার কার্ড আবেদন"
            </p>

            {recognitionError && (
              <div role="alert" className="text-xs text-red-600 bg-red-50 p-2 rounded-lg border border-red-200 flex items-center gap-1.5 mt-2">
                <AlertCircle size={14} className="shrink-0" />
                <span>{recognitionError}</span>
              </div>
            )}
          </div>

          {/* Transcript / Text Input Fallback */}
          <div className="space-y-2">
            <label htmlFor="voice-modal-transcript" className="text-xs font-semibold text-slate-700 block">
              Spoken Transcript (review or edit manually before searching):
            </label>
            <div className="relative">
              <input
                id="voice-modal-transcript"
                type="text"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="Spoken words will appear here or type requirement..."
                className="w-full text-xs p-3 pr-10 rounded-xl border border-slate-300 text-slate-800 focus:ring-2 focus:ring-blue-500"
              />
              {transcript && (
                <button
                  type="button"
                  aria-label="Clear transcript"
                  onClick={() => setTranscript('')}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {transcript.trim() && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  to={`/services?q=${encodeURIComponent(transcript.trim())}`}
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-blue-700"
                >
                  <Search size={12} aria-hidden="true" />
                  <span>Search Services</span>
                </Link>
                <Link
                  to={`/assistant?q=${encodeURIComponent(transcript.trim())}`}
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100"
                >
                  <span>Ask AI Assistant</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>

          {/* Matched Services List */}
          {results?.isValid && results.matches.length > 0 && (
            <div className="space-y-3 pt-2 border-t">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles size={14} className="text-amber-500" />
                  Voice-Matched Civic Schemes ({results.matches.length})
                </h3>
                {isSpeaking && (
                  <button
                    type="button"
                    onClick={() => {
                      stopSpeaking();
                      setIsSpeaking(false);
                      setSpeakingServiceId(null);
                    }}
                    className="text-xs text-red-600 flex items-center gap-1 font-semibold"
                  >
                    <VolumeX size={14} /> Stop Audio
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {results.matches.map(({ service, score, matchReason }) => {
                  const isCurrentlyPlaying = isSpeaking && speakingServiceId === service.id;

                  return (
                    <div
                      key={service.id}
                      className="p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:shadow-sm transition-all"
                      style={{
                        backgroundColor: isCurrentlyPlaying
                          ? 'rgba(56, 189, 248, 0.08)'
                          : 'var(--bg-surface, #ffffff)',
                        borderColor: isCurrentlyPlaying
                          ? 'rgba(56, 189, 248, 0.4)'
                          : 'var(--border-color, #e2e8f0)',
                      }}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-slate-900">
                            {service.name}
                          </h4>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                            {score}% Match
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          {matchReason}
                        </p>
                        <div className="text-[11px] text-slate-500 flex items-center gap-3 pt-0.5">
                          <span>Fees: {service.fees || service.fee || 'Nominal'}</span>
                          <span>•</span>
                          <span>Duration: {service.processingTime || service.timeRequired || 'Standard'}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSpeakService(service)}
                          className={`p-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                            isCurrentlyPlaying
                              ? 'bg-sky-600 text-white border-sky-600'
                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
                          }`}
                          title="Read summary aloud (Text-to-Speech)"
                        >
                          {isCurrentlyPlaying ? <VolumeX size={14} /> : <Volume2 size={14} />}
                          <span>{isCurrentlyPlaying ? 'Stop' : 'Listen'}</span>
                        </button>

                        <Link
                          to={`/services/${service.id}`}
                          onClick={onClose}
                          className="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold flex items-center gap-1 hover:bg-blue-700 transition-colors"
                        >
                          Open <ArrowRight size={12} />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-6 py-4 border-t flex items-center justify-between"
          style={{ borderColor: 'var(--border-color, #e2e8f0)' }}
        >
          <p className="text-[11px] text-slate-500">
            Civic Help Setu never stores raw audio. Browser Web Speech API may send transient speech to your browser&apos;s speech service.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-900 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
