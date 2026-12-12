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
