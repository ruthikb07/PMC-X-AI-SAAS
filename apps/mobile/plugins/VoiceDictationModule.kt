package com.constructionos.field

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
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
            if (recognizer === local) finish("unavailable", "on_device_error_" + error)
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

  override fun onHostResume() {}
  override fun onHostPause() { finish("cancelled", "app_paused") }
  override fun onHostDestroy() { finish("cancelled", "app_closed") }
  override fun invalidate() {
    context.removeLifecycleEventListener(this)
    main.post { finish("cancelled", "module_unloaded") }
    super.invalidate()
  }
}
