import java.awt.image.BufferedImage;
import java.io.BufferedInputStream;
import java.io.IOException;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;

/** One request per process. Document bytes enter through stdin, reports and PNGs leave on stdout. */
public final class RenderPdf {
    private static final int MAX_INPUT = 4_500_000;
    private static final int MAX_PAGES = 500;
    private static final int MAX_EDGE = 2048;

    public static void main(String[] args) {
        try {
            if (args.length != 1) throw new IOException("Choose inspect or a page number.");
            byte[] input = new BufferedInputStream(System.in).readNBytes(MAX_INPUT + 1);
            if (input.length > MAX_INPUT) throw new IOException("File exceeds the upload limit.");
            ImageIO.setUseCache(false);
            try (PDDocument document = Loader.loadPDF(input)) {
                int pages = document.getNumberOfPages();
                if (document.isEncrypted() || pages < 1 || pages > MAX_PAGES) {
                    throw new IOException("Use an unencrypted PDF with 1 to 500 pages.");
                }
                if (args[0].equals("inspect")) {
                    for (PDPage page : document.getPages()) checkedBounds(page);
                    System.out.print(pages);
                    return;
                }
                int index = Integer.parseInt(args[0]) - 1;
                if (index < 0 || index >= pages) throw new IOException("Page out of range.");
                PDRectangle box = checkedBounds(document.getPage(index));
                float scale = Math.min(2f, MAX_EDGE / Math.max(box.getWidth(), box.getHeight()));
                PDFRenderer renderer = new PDFRenderer(document);
                renderer.setSubsamplingAllowed(true);
                BufferedImage image = renderer.renderImage(index, scale, ImageType.RGB);
                try {
                    if (image.getWidth() > MAX_EDGE || image.getHeight() > MAX_EDGE) {
                        throw new IOException("Preview exceeds page bounds.");
                    }
                    if (!ImageIO.write(image, "png", System.out)) throw new IOException("PNG writer unavailable.");
                } finally {
                    image.flush();
                }
            }
        } catch (IOException | IllegalArgumentException | IllegalStateException ex) {
            // Parser exception messages can include private document content.
            System.err.println("Unable to process the selected PDF or page.");
            System.exit(2);
        }
    }

    private static PDRectangle checkedBounds(PDPage page) throws IOException {
        PDRectangle box = page.getCropBox();
        float w = box.getWidth(), h = box.getHeight();
        if (!Float.isFinite(w) || !Float.isFinite(h) || w < 1f || h < 1f || Math.max(w, h) > 144000f) {
            throw new IOException("Invalid page bounds.");
        }
        return box;
    }
}
