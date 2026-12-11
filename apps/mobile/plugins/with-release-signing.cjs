const { withAppBuildGradle } = require("expo/config-plugins");

// Keep native generation repeatable. Gradle signs local release artifacts only
// when all four owner-supplied values exist in the build environment.
function applySigningConfig(source) {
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

function configureReleaseSigning(source) {
  const signed = applySigningConfig(source);
  if (signed.includes('tasks.register("validateConstructionReleaseOrigins"'))
    return signed;
  // The release variant may also be built directly with Gradle outside EAS.
  return (
    signed +
    `
def validateConstructionReleaseOrigins = tasks.register("validateConstructionReleaseOrigins", Exec) {
    workingDir rootProject.projectDir.parentFile
    commandLine "node", "--import", "tsx", "../../scripts/deployment-preflight.mjs", "mobile"
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    dependsOn validateConstructionReleaseOrigins
}
`
  );
}

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = configureReleaseSigning(cfg.modResults.contents);
    return cfg;
  });
module.exports.configureReleaseSigning = configureReleaseSigning;
