package com.documind.ai;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "NativeBackupExporter")
public class NativeBackupExporterPlugin extends Plugin {
    @PluginMethod
    public void saveBackup(PluginCall call) {
        String requestedName = call.getString("fileName", "DocuMind_Backup.zip");
        String base64Data = call.getString("base64Data");
        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("Backup data is missing.");
            return;
        }

        String safeName = new File(requestedName).getName().replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safeName.toLowerCase().endsWith(".zip")) safeName += ".zip";
        byte[] bytes;
        try {
            bytes = Base64.decode(base64Data, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("Backup data could not be decoded.", error);
            return;
        }

        Uri insertedUri = null;
        try {
            String location;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, "application/zip");
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/DocuMind");
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                insertedUri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (insertedUri == null) throw new Exception("Android could not create the backup in Downloads.");
                try (OutputStream output = getContext().getContentResolver().openOutputStream(insertedUri, "w")) {
                    if (output == null) throw new Exception("Android could not open the backup destination.");
                    output.write(bytes);
                    output.flush();
                }
                ContentValues completed = new ContentValues();
                completed.put(MediaStore.Downloads.IS_PENDING, 0);
                getContext().getContentResolver().update(insertedUri, completed, null, null);
                location = "Downloads/DocuMind/" + safeName;
            } else {
                File downloads = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (downloads == null) throw new Exception("App download storage is unavailable.");
                if (!downloads.exists() && !downloads.mkdirs()) throw new Exception("Could not create the app backup folder.");
                File outputFile = new File(downloads, safeName);
                try (FileOutputStream output = new FileOutputStream(outputFile)) {
                    output.write(bytes);
                    output.flush();
                }
                location = outputFile.getAbsolutePath();
            }
            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("location", location);
            result.put("bytes", bytes.length);
            call.resolve(result);
        } catch (Exception error) {
            if (insertedUri != null) {
                try { getContext().getContentResolver().delete(insertedUri, null, null); } catch (Exception ignored) {}
            }
            call.reject("Could not save the backup to Android storage.", error);
        }
    }
}
