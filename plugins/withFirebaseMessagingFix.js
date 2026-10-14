const { withAndroidManifest } = require("@expo/config-plugins");

module.exports = function withFirebaseMessagingFix(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;

    // Ensure tools namespace exists
    if (!manifest.$) manifest.$ = {};
    manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";

    const application = manifest.application?.[0];
    if (!application) return config;

    if (!application["meta-data"]) {
      application["meta-data"] = [];
    }

    const metaData = application["meta-data"];

    // Force replace on the notification color
    let colorMeta = metaData.find(
      (item) =>
        item.$?.["android:name"] ===
        "com.google.firebase.messaging.default_notification_color"
    );

    if (colorMeta) {
      colorMeta.$["tools:replace"] = "android:resource";
      colorMeta.$["android:resource"] = "@color/notification_icon_color";
    } else {
      metaData.push({
        $: {
          "android:name":
            "com.google.firebase.messaging.default_notification_color",
          "android:resource": "@color/notification_icon_color",
          "tools:replace": "android:resource",
        },
      });
    }

    // Optional: also protect the channel id
    let channelMeta = metaData.find(
      (item) =>
        item.$?.["android:name"] ===
        "com.google.firebase.messaging.default_notification_channel_id"
    );

    if (channelMeta) {
      channelMeta.$["tools:replace"] = "android:value";
    }

    return config;
  });
};