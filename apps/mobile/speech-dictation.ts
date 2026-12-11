import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import {
  SUPPORTED_TRANSCRIPT_LANGUAGES,
  parseTranscriptMeasurement,
  type TranscriptLanguage,
  type TranscriptParseReason,
} from "../../packages/contracts/transcript-measurement";

export { SUPPORTED_TRANSCRIPT_LANGUAGES, type TranscriptLanguage };

export type SpeechCaptureOutcome =
  | { status: "ok"; transcript: string; audioProcessing: string }
  | { status: "cancelled"; reason: string }
  | { status: "permission_denied" }
  | { status: "unavailable"; reason: string };

type NativeVoiceModule = {
  requestLanguageModel?: (locale: string) => Promise<string>;
  isLocalSpeechAvailable?: () => Promise<boolean>;
  startLocalDictation?: (languageTag: string) => Promise<{
    status: "ok" | "cancelled" | "unavailable";
    transcript: string;
    reason?: string;
    audioProcessing?: string;
  }>;
};

export async function captureAndroidSpeech(
  language: TranscriptLanguage,
): Promise<SpeechCaptureOutcome> {
  if (Platform.OS !== "android") {
    return { status: "unavailable", reason: "android_only_module" };
  }
  const mod = NativeModules.VoiceDictation as NativeVoiceModule | undefined;
  if (!mod?.startLocalDictation || !(await mod.isLocalSpeechAvailable?.())) {
    return {
      status: "unavailable",
      reason: "on_device_recognizer_unavailable",
    };
  }
  const permission = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: "Microphone access for field dictation",
      message:
        "Construction OS uses Android on-device speech recognition to draft field notes. Manual typing always works offline.",
      buttonPositive: "Allow",
      buttonNegative: "Keep manual mode",
    },
  );
  if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
    return { status: "permission_denied" };
  }
  const locale = SUPPORTED_TRANSCRIPT_LANGUAGES[language].androidLocale;
  const res = await mod.startLocalDictation(locale);
  if (res.status === "ok" && res.transcript.trim()) {
    return {
      status: "ok",
      transcript: res.transcript.trim(),
      audioProcessing: res.audioProcessing ?? "android_on_device",
    };
  }
  if (res.status === "unavailable") {
    return {
      status: "unavailable",
      reason: res.reason ?? "speech_recognizer_unavailable",
    };
  }
  return { status: "cancelled", reason: res.reason ?? "cancelled_by_user" };
}

export function evaluateSpeechDraft(
  transcript: string,
  taskUnit: string | undefined,
): {
  suggestedQuantity: string | null;
  detectedUnit: string | null;
  reason: TranscriptParseReason | "unit_mismatch";
  statusMessage: string;
} {
  const parsed = parseTranscriptMeasurement(transcript);
  if (!parsed.measurement) {
    const messages: Record<TranscriptParseReason, string> = {
      matched: "",
      range:
        "Range detected (e.g. X to Y); quantity left blank for human confirmation.",
      rate: "Rate detected (per hour/shift); enter total completed quantity manually.",
      negated_or_future:
        "Planned or negated wording detected; completed quantity not prefilled.",
      subtotal_only:
        "Subtotal-only value detected; enter full completed quantity manually.",
      ambiguous_multiple:
        "Multiple quantities detected; confirm one completed quantity manually.",
      missing_or_invalid:
        "No unambiguous completed quantity detected; enter quantity manually.",
    };
    return {
      suggestedQuantity: null,
      detectedUnit: null,
      reason: parsed.reason,
      statusMessage: messages[parsed.reason],
    };
  }
  if (taskUnit && parsed.measurement.unit !== taskUnit) {
    return {
      suggestedQuantity: null,
      detectedUnit: parsed.measurement.unit,
      reason: "unit_mismatch",
      statusMessage: `Detected ${parsed.measurement.quantity} ${parsed.measurement.unit}, which differs from task unit ${taskUnit}. Enter confirmed quantity manually.`,
    };
  }
  return {
    suggestedQuantity: parsed.measurement.quantity,
    detectedUnit: parsed.measurement.unit,
    reason: "matched",
    statusMessage: `Suggested ${parsed.measurement.quantity} ${parsed.measurement.unit} prefilled from on-device transcript. Verify notes, photo, and quantity before saving.`,
  };
}

export async function requestSpeechModel(language: TranscriptLanguage) {
  const mod = NativeModules.VoiceDictation as NativeVoiceModule | undefined;
  return (
    mod?.requestLanguageModel?.(
      SUPPORTED_TRANSCRIPT_LANGUAGES[language].androidLocale,
    ) ?? "Install the offline language pack in Android speech settings."
  );
}
