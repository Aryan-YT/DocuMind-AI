# Android native file opener integration

This folder contains the custom Android bridge source. It is intentionally kept outside the generated `android/` folder so `npx cap add android` can create a clean Capacitor project first.

1. Install dependencies: `npm install`.
2. Add Android platform: `npx cap add android`.
3. Copy `NativeFileOpenerPlugin.java` into `android/app/src/main/java/com/documind/ai/`.
4. Copy `documind_file_paths.xml` into `android/app/src/main/res/xml/` (create `xml` if needed).
5. In `android/app/src/main/AndroidManifest.xml`, inside `<application>`, add:

```xml
<provider
    android:name="androidx.core.content.FileProvider"
    android:authorities="${applicationId}.fileprovider"
    android:exported="false"
    android:grantUriPermissions="true">
    <meta-data
        android:name="android.support.FILE_PROVIDER_PATHS"
        android:resource="@xml/documind_file_paths" />
</provider>
```

6. In `MainActivity.java`, register the plugin:

```java
import com.documind.ai.NativeFileOpenerPlugin;

@Override
public void onCreate(Bundle savedInstanceState) {
    registerPlugin(NativeFileOpenerPlugin.class);
    super.onCreate(savedInstanceState);
}
```

7. Run `npm run android`, then `npm run cap:open` to open Android Studio.

The React UI calls this bridge only when running as a native Capacitor app. In a normal browser, it continues to use the Web Share API/download fallback. The native bridge writes a temporary cache copy and launches Android's `ACTION_VIEW` chooser with a read-only content URI; it does not expose the app's private database path.


## Native backup export (Android Downloads)

Copy `NativeBackupExporterPlugin.java` into `android/app/src/main/java/com/documind/ai/`. Register it in `MainActivity.java` with `registerPlugin(NativeBackupExporterPlugin.class);`. The app writes ZIP backups through Android MediaStore into `Downloads/DocuMind/` on Android 10 and newer. No broad storage permission is required. On older Android versions, the fallback is app-specific external Downloads storage.
