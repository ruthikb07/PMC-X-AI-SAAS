const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const VOICE_DICTATION_MODULE = `package com.constructionos.field

import android.app.Activity
import android.content.Intent
import android.speech.RecognizerIntent
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class VoiceDictationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var pendingPromise: Promise? = null
  private var preferOfflineMode = true

  private val activityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?,
    ) {
      if (requestCode != SPEECH_REQUEST_CODE) return
      val promise = pendingPromise ?: return
      pendingPromise = null
      val result = Arguments.createMap()
      if (resultCode == Activity.RESULT_OK) {
        val matches = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
        val transcript = matches?.firstOrNull()?.trim() ?: ""
        result.putString("status", if (transcript.isNotEmpty()) "ok" else "cancelled")
        result.putString("transcript", transcript)
        result.putString(
          "audioProcessing",
          if (preferOfflineMode) "android_device_prefer_offline" else "android_system_recognizer",
        )
        promise.resolve(result)
      } else {
        result.putString("status", "cancelled")
        result.putString("transcript", "")
        result.putString("reason", "cancelled_by_user")
        promise.resolve(result)
      }
    }
  }

  init {
    reactContext.addActivityEventListener(activityEventListener)
  }

  override fun getName(): String = "VoiceDictation"

  @ReactMethod
  fun isSpeechAvailable(promise: Promise) {
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
    val activities = reactContext.packageManager.queryIntentActivities(intent, 0)
    promise.resolve(activities.isNotEmpty())
  }

  @ReactMethod
  fun cancelDictation(promise: Promise) {
    val current = pendingPromise
    pendingPromise = null
    if (current != null) {
      val result = Arguments.createMap()
      result.putString("status", "cancelled")
      result.putString("transcript", "")
      result.putString("reason", "cancelled_by_request")
      current.resolve(result)
    }
    promise.resolve(true)
  }

  @ReactMethod
  fun startDictation(languageTag: String, preferOffline: Boolean, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      val result = Arguments.createMap()
      result.putString("status", "unavailable")
      result.putString("transcript", "")
      result.putString("reason", "no_active_activity")
      promise.resolve(result)
      return
    }
    pendingPromise?.let { prev ->
      val prevRes = Arguments.createMap()
      prevRes.putString("status", "cancelled")
      prevRes.putString("transcript", "")
      prevRes.putString("reason", "superseded")
      prev.resolve(prevRes)
    }
    preferOfflineMode = preferOffline
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
      putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
      putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, preferOffline)
      putExtra(RecognizerIntent.EXTRA_PROMPT, "Dictate completed field work")
    }
    val activities = reactContext.packageManager.queryIntentActivities(intent, 0)
    if (activities.isEmpty()) {
      val result = Arguments.createMap()
      result.putString("status", "unavailable")
      result.putString("transcript", "")
      result.putString("reason", "speech_recognizer_unavailable")
      promise.resolve(result)
      return
    }
    pendingPromise = promise
    try {
      activity.startActivityForResult(intent, SPEECH_REQUEST_CODE)
    } catch (_: Exception) {
      pendingPromise = null
      val result = Arguments.createMap()
      result.putString("status", "unavailable")
      result.putString("transcript", "")
      result.putString("reason", "launch_failed")
      promise.resolve(result)
    }
  }

  companion object {
    private const val SPEECH_REQUEST_CODE = 42081
  }
}
`;

const VOICE_DICTATION_PACKAGE = `package com.constructionos.field

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

class VoiceDictationPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(VoiceDictationModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<View, ReactShadowNode<*>>> = emptyList()
}
`;

module.exports = function withAndroidSpeech(config) {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest["uses-permission"] = manifest["uses-permission"] || [];
    const hasRecord = manifest["uses-permission"].some(
      (p) => p.$?.["android:name"] === "android.permission.RECORD_AUDIO",
    );
    if (!hasRecord) {
      manifest["uses-permission"].push({
        $: { "android:name": "android.permission.RECORD_AUDIO" },
      });
    }
    manifest.queries = manifest.queries || [{}];
    const queryBlock = manifest.queries[0];
    queryBlock.intent = queryBlock.intent || [];
    const hasRecQuery = queryBlock.intent.some((i) =>
      i.action?.some(
        (a) => a.$?.["android:name"] === "android.speech.RecognitionService",
      ),
    );
    if (!hasRecQuery) {
      queryBlock.intent.push({
        action: [
          { $: { "android:name": "android.speech.RecognitionService" } },
        ],
      });
    }
    return cfg;
  });

  config = withMainApplication(config, (cfg) => {
    const line = "          add(VoiceDictationPackage())";
    if (!cfg.modResults.contents.includes("VoiceDictationPackage()")) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        "// add(MyReactNativePackage())",
        "// add(MyReactNativePackage())\n" + line,
      );
    }
    return cfg;
  });

  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const dir = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        "com",
        "constructionos",
        "field",
      );
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "VoiceDictationModule.kt"),
        VOICE_DICTATION_MODULE,
        "utf8",
      );
      fs.writeFileSync(
        path.join(dir, "VoiceDictationPackage.kt"),
        VOICE_DICTATION_PACKAGE,
        "utf8",
      );
      return cfg;
    },
  ]);
};
