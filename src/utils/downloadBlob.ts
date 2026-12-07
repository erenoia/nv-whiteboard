import { isNativeCapacitor } from './apiBase';

interface AndroidExportBridge {
  saveFile?: (base64Data: string, mimeType: string, filename: string) => boolean;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode file data'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Triggers a file download in standard browsers or saves directly to Android
 * Downloads via the native Capacitor WebView bridge when running as an APK.
 */
export async function downloadBlob(blob: Blob, filename: string): Promise<'native' | 'browser'> {
  if (typeof window !== 'undefined' && isNativeCapacitor()) {
    const bridge = (window as unknown as { AndroidNativeExport?: AndroidExportBridge })
      .AndroidNativeExport;
    if (bridge?.saveFile) {
      const base64 = await blobToBase64(blob);
      const ok = bridge.saveFile(base64, blob.type || 'application/octet-stream', filename);
      if (ok) {
        return 'native';
      }
      throw new Error('Native export bridge failed');
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'browser';
}
