package com.constructionos.field

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.ModelDownloadListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.facebook.react.bridge.*

class VoiceDictationModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), LifecycleEventListener {
  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private var pending: Promise? = null
  private val timeout = Runnable { finish("unavailable", "recognizer_timeout") }

  init { context.addLifecycleEventListener(this) }
  override fun getName() = "VoiceDictation"

  private fun available() = Build.VERSION.SDK_INT >= 31 &&
    SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

  @ReactMethod
  fun isLocalSpeechAvailable(promise: Promise) {
    main.post { promise.resolve(runCatching { available() }.getOrDefault(false)) }
  }

  private fun finish(status: String, reason: String = "", transcript: String = "") {
    val promise = pending ?: return
    pending = null
    main.removeCallbacks(timeout)
    val previous = recognizer
    recognizer = null
    previous?.destroy()
    promise.resolve(Arguments.createMap().apply {
      putString("status", status)
      putString("reason", reason)
      putString("transcript", transcript)
      putString("audioProcessing", "android_on_device")
    })
  }

  @ReactMethod
  fun startLocalDictation(languageTag: String, promise: Promise) {
    main.post {
      finish("cancelled", "superseded")
      pending = promise
      try {
        if (Build.VERSION.SDK_INT < 31 || !available() || context.currentActivity == null) {
          finish("unavailable", "on_device_recognizer_unavailable")
          return@post
        }
        val local = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
        recognizer = local
        local.setRecognitionListener(object : RecognitionListener {
          override fun onResults(results: Bundle?) {
            if (recognizer !== local) return
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
              ?.firstOrNull()?.trim().orEmpty()
            if (text.isEmpty()) finish("cancelled", "empty_result")
            else finish("ok", transcript = text)
          }
          override fun onError(error: Int) {
            if (recognizer === local) finish("unavailable",
              if (error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE) "model_missing" else "on_device_error_" + error)
          }
          override fun onReadyForSpeech(params: Bundle?) {}
          override fun onBeginningOfSpeech() {}
          override fun onRmsChanged(rmsdB: Float) {}
          override fun onBufferReceived(buffer: ByteArray?) {}
          override fun onEndOfSpeech() {}
          override fun onPartialResults(partialResults: Bundle?) {}
          override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        main.postDelayed(timeout, 30000)
        local.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
          putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        })
      } catch (_: RuntimeException) {
        finish("unavailable", "on_device_start_failed")
      }
    }
  }

  private var download: SpeechRecognizer? = null
  private var downloadPromise: Promise? = null
  private val downloadTimeout = Runnable { completeDownload("Check your language pack in Android speech settings and retry.") }

  private fun completeDownload(message: String) {
    main.removeCallbacks(downloadTimeout)
    val promise = downloadPromise
    downloadPromise = null
    download?.destroy()
    download = null
    promise?.resolve(message)
  }

  @ReactMethod
  fun requestLanguageModel(languageTag: String, promise: Promise) {
    main.post {
      if (Build.VERSION.SDK_INT < 33 || !available()) {
        promise.resolve("Open Android speech settings and install the offline language pack, then retry dictation.")
        return@post
      }
      if (download != null) {
        promise.resolve("A language pack request is already in progress.")
        return@post
      }
      downloadPromise = promise
      try {
        val local = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
        download = local
        main.postDelayed(downloadTimeout, 30000)
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
        }
        local.checkRecognitionSupport(intent, context.mainExecutor, object : RecognitionSupportCallback {
          override fun onSupportResult(support: RecognitionSupport) {
            if (download !== local) return
            if (support.installedOnDeviceLanguages.any { it.equals(languageTag, true) }) {
              completeDownload("Language pack installed. Retry dictation.")
              return
            }
            if (support.pendingOnDeviceLanguages.any { it.equals(languageTag, true) }) {
              completeDownload("Language pack download scheduled. Retry when Android finishes.")
              return
            }
            try {
              if (Build.VERSION.SDK_INT >= 34) {
                local.triggerModelDownload(intent, context.mainExecutor, object : ModelDownloadListener {
                  override fun onProgress(completedPercent: Int) {
                    if (download === local) {
                      main.removeCallbacks(downloadTimeout)
                      main.postDelayed(downloadTimeout, 30000)
                      context.emitDeviceEvent("ConstructionSpeechModelProgress", completedPercent)
                    }
                  }
                  override fun onScheduled() { if (download === local) completeDownload("Language pack download scheduled. Retry when Android finishes.") }
                  override fun onSuccess() { if (download === local) completeDownload("Language pack ready. Retry dictation.") }
                  override fun onError(error: Int) { if (download === local) completeDownload("Download unavailable ($error). Install the language pack in Android speech settings.") }
                })
              } else {
                local.triggerModelDownload(intent)
                completeDownload("Language pack requested. Check Android speech settings, then retry.")
              }
            } catch (_: RuntimeException) { completeDownload("Open Android speech settings to install the offline language pack.") }
          }
          override fun onError(error: Int) {
            if (download === local) completeDownload("Android could not check model support ($error). Install the offline language pack in speech settings.")
          }
        })
      } catch (_: RuntimeException) { completeDownload("Open Android speech settings to install the offline language pack.") }
    }
  }

  override fun onHostResume() {}
  override fun onHostPause() { finish("cancelled", "app_paused") }
  override fun onHostDestroy() { finish("cancelled", "app_closed"); completeDownload("Language pack request closed.") }
  override fun invalidate() {
    context.removeLifecycleEventListener(this)
    main.post { finish("cancelled", "module_unloaded"); completeDownload("Language pack request closed.") }
    super.invalidate()
  }
}
