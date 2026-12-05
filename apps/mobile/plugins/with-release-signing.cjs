const { withAppBuildGradle } = require("expo/config-plugins");

// Keep native generation repeatable. Gradle signs local release artifacts only
// when all four owner-supplied values exist in the build environment.
function configureReleaseSigning(source) {
  if (source.includes("def constructionSigning =")) return source;
  const signingSection = /^( *)signingConfigs \{/m;
  const templateRelease =
    /(\n *release \{(?:\s*\/\/[^\n]*)*\s*)signingConfig signingConfigs\.debug/;
  if (!signingSection.test(source) || !templateRelease.test(source)) {
    throw new Error("Review the new Android signing template before building.");
  }
  return source
    .replace(
      signingSection,
      `    def constructionSigning = [
        storePath: System.getenv("CONSTRUCTION_ANDROID_KEYSTORE"),
        storePass: System.getenv("CONSTRUCTION_ANDROID_STORE_PASSWORD"),
        aliasName: System.getenv("CONSTRUCTION_ANDROID_KEY_ALIAS"),
        keyPass: System.getenv("CONSTRUCTION_ANDROID_KEY_PASSWORD")
    ]
    def suppliedSigningValues = constructionSigning.values().count { it }
    if (suppliedSigningValues > 0 && suppliedSigningValues < 4) {
        throw new GradleException("Supply all four Construction OS release signing settings.")
    }
    signingConfigs {
        if (suppliedSigningValues == 4) {
            constructionRelease {
                storeFile rootProject.file(constructionSigning.storePath)
                storePassword constructionSigning.storePass
                keyAlias constructionSigning.aliasName
                keyPassword constructionSigning.keyPass
            }
        }`,
    )
    .replace(
      templateRelease,
      "$1signingConfig signingConfigs.findByName('constructionRelease')",
    );
}

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = configureReleaseSigning(cfg.modResults.contents);
    return cfg;
  });
module.exports.configureReleaseSigning = configureReleaseSigning;
