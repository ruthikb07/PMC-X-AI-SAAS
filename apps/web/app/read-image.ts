export async function readImage(file: File) {
  if (!file.size || file.size > 4500000)
    throw Error("Choose a JPEG or PNG up to 4.5 MB.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Cannot read file."));
    reader.readAsDataURL(file);
  });
}
