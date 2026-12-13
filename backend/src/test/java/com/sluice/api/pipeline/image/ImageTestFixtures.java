package com.sluice.api.pipeline.image;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.zip.CRC32;
import java.util.zip.Deflater;

/** Builds small in-memory images, including headers that declare absurd dimensions. */
public final class ImageTestFixtures {
    private static final byte[] PNG_SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};

    private ImageTestFixtures() {}

    public static byte[] encode(int width, int height, String format) throws IOException {
        int type = "jpg".equals(format) ? BufferedImage.TYPE_INT_RGB : BufferedImage.TYPE_INT_ARGB;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (!ImageIO.write(new BufferedImage(width, height, type), format, out)) {
            throw new IllegalStateException("No writer for " + format);
        }
        return out.toByteArray();
    }

    /** Source quadrant colours of {@link #quadrantJpeg}: top-left, top-right, bottom-left, bottom-right. */
    public static final int[] QUADRANT_COLORS = {0xE02020, 0x20C020, 0x2020E0, 0xE0E020};

    /**
     * A JPEG of four flat quadrants (red, green, blue, yellow) that carries an EXIF orientation. The pixels are
     * stored unrotated, exactly like a phone photo, so a reader must apply the tag to display it upright.
     * An orientation of 0 writes no EXIF segment.
     */
    public static byte[] quadrantJpeg(int width, int height, int orientation) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                int quadrant = (y < height / 2 ? 0 : 2) + (x < width / 2 ? 0 : 1);
                image.setRGB(x, y, QUADRANT_COLORS[quadrant]);
            }
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "jpg", out);
        byte[] jpeg = out.toByteArray();
        if (orientation == 0) return jpeg;
        byte[] tiff = ByteBuffer.allocate(26)
                .put((byte) 'M').put((byte) 'M').putShort((short) 42).putInt(8)
                .putShort((short) 1)
                .putShort((short) 0x0112).putShort((short) 3).putInt(1)
                .putShort((short) orientation).putShort((short) 0)
                .putInt(0)
                .array();
        byte[] payload = new byte[6 + tiff.length];
        System.arraycopy(new byte[] {'E', 'x', 'i', 'f', 0, 0}, 0, payload, 0, 6);
        System.arraycopy(tiff, 0, payload, 6, tiff.length);
        ByteArrayOutputStream withExif = new ByteArrayOutputStream();
        withExif.write(jpeg, 0, 2);
        withExif.write(0xFF);
        withExif.write(0xE1);
        withExif.write((payload.length + 2) >>> 8);
        withExif.write((payload.length + 2) & 0xFF);
        withExif.write(payload);
        // Phones write Exif straight after SOI with no JFIF segment; ImageIO writes JFIF, so drop it.
        int rest = 2;
        if ((jpeg[2] & 0xFF) == 0xFF && (jpeg[3] & 0xFF) == 0xE0) {
            rest = 4 + (((jpeg[4] & 0xFF) << 8) | (jpeg[5] & 0xFF));
        }
        withExif.write(jpeg, rest, jpeg.length - rest);
        return withExif.toByteArray();
    }

    /** A noisy JPEG cut short, so the decoder runs out of data part way through the image. */
    public static byte[] truncatedJpeg() throws IOException {
        BufferedImage image = new BufferedImage(120, 120, BufferedImage.TYPE_INT_RGB);
        java.util.Random random = new java.util.Random(7);
        for (int y = 0; y < 120; y++) {
            for (int x = 0; x < 120; x++) image.setRGB(x, y, random.nextInt(0x1000000));
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "jpg", out);
        byte[] full = out.toByteArray();
        return java.util.Arrays.copyOf(full, full.length / 2);
    }

    /** Bytes that are not any image format. */
    public static byte[] randomBytes(int length) {
        byte[] bytes = new byte[length];
        new java.util.Random(11).nextBytes(bytes);
        bytes[0] = 0x00;
        return bytes;
    }

    /** A structurally valid PNG whose IHDR declares the given size but whose pixel data is a few bytes. */
    public static byte[] pngDeclaring(int width, int height) throws IOException {
        byte[] scanline = new byte[] {0, 0};
        return png(width, height, deflate(scanline));
    }

    /** A PNG with a valid header (and CRCs) whose IDAT payload is not a zlib stream. */
    public static byte[] pngWithGarbageData(int width, int height) throws IOException {
        byte[] garbage = new byte[64];
        for (int i = 0; i < garbage.length; i++) garbage[i] = (byte) (0xA5 ^ (i * 31));
        return png(width, height, garbage);
    }

    private static byte[] png(int width, int height, byte[] idatPayload) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(PNG_SIGNATURE);
        byte[] header = ByteBuffer.allocate(13)
                .putInt(width).putInt(height).put((byte) 8).put((byte) 0).put((byte) 0).put((byte) 0).put((byte) 0)
                .array();
        chunk(out, "IHDR", header);
        chunk(out, "IDAT", idatPayload);
        chunk(out, "IEND", new byte[0]);
        return out.toByteArray();
    }

    private static void chunk(ByteArrayOutputStream out, String type, byte[] data) throws IOException {
        byte[] typeBytes = type.getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        out.write(ByteBuffer.allocate(4).putInt(data.length).array());
        out.write(typeBytes);
        out.write(data);
        CRC32 crc = new CRC32();
        crc.update(typeBytes);
        crc.update(data);
        out.write(ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
    }

    private static byte[] deflate(byte[] data) {
        Deflater deflater = new Deflater();
        deflater.setInput(data);
        deflater.finish();
        byte[] buffer = new byte[64];
        int length = deflater.deflate(buffer);
        deflater.end();
        return java.util.Arrays.copyOf(buffer, length);
    }
}
