const { withAndroidManifest, AndroidConfig } = require('@expo/config-plugins');

/**
 * Configures AndroidManifest.xml so standalone release/preview APKs:
 * 1. Allow http:// cleartext traffic to local Shop Wi-Fi POS servers (e.g. http://192.168.x.x:8000).
 * 2. Disable Android Auto Backup so uninstalling the APK clears saved store/login tokens cleanly.
 */
module.exports = function withAndroidSecurity(config) {
  return withAndroidManifest(config, (mod) => {
    const mainApplication = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    mainApplication.$['android:usesCleartextTraffic'] = 'true';
    mainApplication.$['android:allowBackup'] = 'false';
    return mod;
  });
};
