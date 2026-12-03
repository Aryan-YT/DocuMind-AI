package com.documind.ai;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

@CapacitorPlugin(name = "NativeFileOpener")
public class NativeFileOpenerPlugin extends Plugin {
    @PluginMethod
    public void openFile(PluginCall call) {
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String base64Data = call.getString("base64Data");
        if (fileName == null || base64Data == null) {
            call.reject("Missing file name or file data.");
            return;
        }
        try {
            String safeName = new File(fileName).getName().replaceAll("[^a-zA-Z0-9._-]", "_");
            if (safeName.isEmpty()) safeName = "document";
            File sharedDir = new File(getContext().getCacheDir(), "shared");
            if (!sharedDir.exists() && !sharedDir.mkdirs()) throw new IOException("Could not create temporary file storage.");
            File output = new File(sharedDir, System.currentTimeMillis() + "_" + safeName);
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            try (FileOutputStream stream = new FileOutputStream(output)) {
                stream.write(bytes);
                stream.flush();
            }
            Uri contentUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", output);
            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(contentUri, mimeType);
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(viewIntent, "Open with");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Unable to open the file with another Android app.", error);
        }
    }
}
