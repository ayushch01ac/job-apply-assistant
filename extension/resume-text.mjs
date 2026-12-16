export async function readResumeText(file) {
  const {getDocument, GlobalWorkerOptions} = await import("./vendor/pdfjs/pdf.min.mjs");
  GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
  const task = getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useSystemFonts: false});
  try {
    const pdf = await task.promise;
    const parts = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 20); i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      parts.push(content.items.map(item => item.str ?? "").join(" "));
    }
    return parts.join("\n");
  } finally {
    await task.destroy();
  }
}
