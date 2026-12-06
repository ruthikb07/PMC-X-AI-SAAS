import * as Camera from "expo-image-picker";
import { File, Paths } from "expo-file-system";

export async function captureFieldPhoto() {
  const permission = await Camera.requestCameraPermissionsAsync();
  if (!permission.granted)
    throw Error("Camera access is required to capture evidence.");
  const image = await Camera.launchCameraAsync({
    mediaTypes: ["images"],
    base64: true,
    quality: 0.5,
  });
  if (image.canceled) return null;
  const asset = image.assets[0];
  try {
    if (!asset?.base64 || asset.base64.length > 6000000)
      throw Error("Photograph is too large. Use a lower camera resolution.");
    return asset.base64;
  } finally {
    if (asset?.uri.startsWith("file:")) {
      const file = new File(asset.uri);
      if (
        file.uri.startsWith(Paths.cache.uri.replace(/\/?$/, "/")) &&
        file.exists
      )
        await file.delete();
    }
  }
}
