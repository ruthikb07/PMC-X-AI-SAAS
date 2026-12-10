const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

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
      fs.copyFileSync(
        path.join(__dirname, "VoiceDictationModule.kt"),
        path.join(dir, "VoiceDictationModule.kt"),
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
