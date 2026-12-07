export async function readImage(
  file: File,
  limitMessage = "Choose a JPEG or PNG up to 4.5 MB.",
) {
  if (!file.size || file.size > 4500000) throw Error(limitMessage);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Cannot read file."));
    reader.readAsDataURL(file);
  });
}
