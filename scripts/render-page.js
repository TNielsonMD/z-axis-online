// Renders one page of a PDF to PNG with macOS PDFKit (no poppler needed). Run through osascript:
//   osascript -l JavaScript scripts/render-page.js <file.pdf> <page, 1-based> <out.png> [width px, default 1600]
ObjC.import("AppKit");
ObjC.import("Quartz");
function run(argv) {
  const [file, pageArg, out, widthArg] = argv;
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(file));
  if (!doc || doc.isNil()) throw new Error("cannot open " + file);
  const n = Number(pageArg);
  if (!(n >= 1 && n <= doc.pageCount)) throw new Error("page " + pageArg + " out of 1–" + doc.pageCount);
  const page = doc.pageAtIndex(n - 1);
  const box = page.boundsForBox($.kPDFDisplayBoxCropBox);
  const width = Number(widthArg || 1600);
  const scale = width / box.size.width;
  const w = Math.round(box.size.width * scale), h = Math.round(box.size.height * scale);
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
    null, w, h, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
  const ctx = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep);
  $.NSGraphicsContext.saveGraphicsState;
  $.NSGraphicsContext.setCurrentContext(ctx);
  $.NSColor.whiteColor.setFill;
  $.NSRectFill($.NSMakeRect(0, 0, w, h));
  const cg = ctx.CGContext;
  $.CGContextScaleCTM(cg, scale, scale);
  page.drawWithBoxToContext($.kPDFDisplayBoxCropBox, cg);
  ctx.flushGraphics;
  $.NSGraphicsContext.restoreGraphicsState;
  const data = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $());
  if (!data.writeToFileAtomically(out, true)) throw new Error("cannot write " + out);
  return `${out} ${w}x${h} (page ${n} of ${doc.pageCount})`;
}
