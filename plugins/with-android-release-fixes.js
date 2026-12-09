/**
 * Expo config plugin: make @stripe/stripe-react-native build in release mode without the optional
 * Google Pay card push-provisioning add-on (we don't use it).
 *
 * 1. Stripe declares stripe-android-issuing-push-provisioning as `compileOnly`. Its POM depends on
 *    com.google.android.gms:play-services-tapandpay, which is not on any public Maven repository,
 *    so Gradle fails resolving the lint classpath. Exclude that artifact everywhere.
 * 2. Because the add-on is compileOnly, its classes are absent at shrink time and R8 fails with
 *    "Missing class com.stripe.android.pushProvisioning.*". Tell R8 they are intentionally absent.
 *
 * 3. R8 shrinking (on by default in the Expo template) strips the Room-generated
 *    androidx.work.impl.WorkDatabase_Impl that WorkManager creates by reflection, so the app
 *    crashed on launch. Release builds are not minified; the APK is larger but complete.
 */
const fs = require("fs");
const path = require("path");
const { withDangerousMod, withGradleProperties, withProjectBuildGradle } = require("expo/config-plugins");

const GRADLE_MARKER = "// [instasupply] exclude unpublished tapandpay";
const GRADLE_SNIPPET = `
${GRADLE_MARKER}
subprojects { sub ->
  sub.configurations.configureEach { conf ->
    conf.exclude group: "com.google.android.gms", module: "play-services-tapandpay"
  }
}
`;

const PROGUARD_MARKER = "# [instasupply] stripe push provisioning is optional";
const PROGUARD_SNIPPET = `
${PROGUARD_MARKER}
-dontwarn com.stripe.android.pushProvisioning.**
-dontwarn com.google.android.gms.tapandpay.**
`;

const withGradleExclude = (config) =>
  withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language === "groovy" && !cfg.modResults.contents.includes(GRADLE_MARKER)) {
      cfg.modResults.contents += GRADLE_SNIPPET;
    }
    return cfg;
  });

const withProguardRules = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, "app", "proguard-rules.pro");
      const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      if (!current.includes(PROGUARD_MARKER)) fs.writeFileSync(file, current + PROGUARD_SNIPPET);
      return cfg;
    },
  ]);

const withMinifyOff = (config) =>
  withGradleProperties(config, (cfg) => {
    const set = (key, value) => {
      const item = cfg.modResults.find((i) => i.type === "property" && i.key === key);
      if (item) item.value = value;
      else cfg.modResults.push({ type: "property", key, value });
    };
    set("android.enableMinifyInReleaseBuilds", "false");
    set("android.enableShrinkResourcesInReleaseBuilds", "false");
    return cfg;
  });

module.exports = function withAndroidReleaseFixes(config) {
  return withMinifyOff(withProguardRules(withGradleExclude(config)));
};
