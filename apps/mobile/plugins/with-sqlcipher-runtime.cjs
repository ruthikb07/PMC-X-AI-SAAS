const { withAppBuildGradle } = require("expo/config-plugins");

// expo-sqlite links libcrypto from the OpenSSL Prefab archive at compile time.
// Its AAR has no jni/ directory, so the APK needs an explicit packaging step.
const runtime = `
configurations { constructionSqlCipherRuntime }
dependencies { constructionSqlCipherRuntime 'io.github.ronickg:openssl:3.3.2-1@aar' }
def constructionCryptoDirectory = layout.buildDirectory.dir('generated/sqlcipher/jniLibs')
def unpackSqlCipherRuntime = tasks.register('unpackSqlCipherRuntime', Sync) {
    from({ zipTree(configurations.constructionSqlCipherRuntime.singleFile) }) {
        include 'prefab/modules/crypto/libs/android.*/libcrypto.so'
        eachFile { item ->
            def abi = item.relativePath.segments[-2].substring('android.'.length())
            item.path = abi + '/libcrypto.so'
        }
        includeEmptyDirs = false
    }
    into constructionCryptoDirectory
}
android.sourceSets.main.jniLibs.srcDir(constructionCryptoDirectory.get().asFile)
tasks.named('preBuild').configure { dependsOn(unpackSqlCipherRuntime) }
`;

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    if (
      !cfg.modResults.contents.includes(
        "configurations { constructionSqlCipherRuntime }",
      )
    ) {
      cfg.modResults.contents += runtime;
    }
    return cfg;
  });
