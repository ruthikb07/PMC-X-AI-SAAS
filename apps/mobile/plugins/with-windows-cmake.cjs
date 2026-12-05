const { withAppBuildGradle } = require("expo/config-plugins");

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    // Keep Ninja's generated object paths within the Windows toolchain limit.
    const setting =
      "android.defaultConfig.externalNativeBuild.cmake.arguments '-DCMAKE_OBJECT_PATH_MAX=230'";
    if (!cfg.modResults.contents.includes(setting)) {
      cfg.modResults.contents +=
        "\nif (org.gradle.internal.os.OperatingSystem.current().isWindows()) {\n    " +
        setting +
        "\n}\n";
    }
    return cfg;
  });
