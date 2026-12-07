package com.erenoia.whiteboard;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        Bridge currentBridge = getBridge();
        if (currentBridge != null && currentBridge.getWebView() != null) {
            currentBridge.getWebView().addJavascriptInterface(new AndroidExportBridge(), "AndroidNativeExport");
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                Bridge b = getBridge();
                if (b == null || b.getWebView() == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                b.getWebView().evaluateJavascript(
                    "(function(){try{return window.__erenoiaHandleAndroidBack?Boolean(window.__erenoiaHandleAndroidBack()):false;}catch(e){return false;}})()",
                    result -> {
                        if (!"true".equals(result)) {
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            setEnabled(true);
                        }
                    }
                );
            }
        });
    }

    private final class AndroidExportBridge {
        @JavascriptInterface
        public boolean saveFile(String base64Data, String mimeType, String filename) {
            if (base64Data == null || base64Data.isEmpty()) {
                return false;
            }
            final String safeName = sanitizeFilename(filename);
            final String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
                ? mimeType.trim()
                : "application/octet-stream";

            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Whiteboard");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);

                    Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (itemUri == null) {
                        return false;
                    }
                    try (OutputStream out = resolver.openOutputStream(itemUri)) {
                        if (out == null) {
                            resolver.delete(itemUri, null, null);
                            return false;
                        }
                        out.write(bytes);
                    }
                    ContentValues doneValues = new ContentValues();
                    doneValues.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(itemUri, doneValues, null, null);
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) {
                        dir = getFilesDir();
                    }
                    File target = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(target)) {
                        fos.write(bytes);
                    }
                }

                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Saved to Downloads: " + safeName, Toast.LENGTH_SHORT).show()
                );
                return true;
            } catch (Exception ex) {
                return false;
            }
        }

        private String sanitizeFilename(String raw) {
            if (raw == null || raw.trim().isEmpty()) {
                return "whiteboard-export.bin";
            }
            String base = new File(raw).getName().replaceAll("[^a-zA-Z0-9._-]", "_");
            base = base.replaceAll("^\\.+", "");
            return base.isEmpty() ? "whiteboard-export.bin" : base;
        }
    }
}
