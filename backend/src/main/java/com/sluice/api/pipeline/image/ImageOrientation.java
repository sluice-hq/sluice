package com.sluice.api.pipeline.image;

import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.Graphics2D;
import java.awt.AlphaComposite;
import java.awt.image.BufferedImage;
import java.io.IOException;

/**
 * Reads the EXIF orientation of a JPEG and turns the decoded pixels upright. Phone cameras store the sensor
 * orientation in EXIF and leave the pixels sideways; every processor here writes output without EXIF, so the
 * rotation has to happen on decode or the result is permanently sideways.
 *
 * <p>The JDK JPEG reader already exposes the raw APP1 segment through its native metadata tree, so no extra
 * library is needed to find it; only the few bytes of TIFF structure holding tag 0x0112 are parsed here.
 */
public final class ImageOrientation {
    public static final int NORMAL = 1;
    private static final int MAX_SEGMENTS = 64;
    private static final int APP1_MARKER = 0xE1;
    private static final int ORIENTATION_TAG = 0x0112;
    private static final byte[] EXIF_HEADER = {'E', 'x', 'i', 'f', 0, 0};

    private ImageOrientation() {}

    /**
     * The EXIF orientation (1 to 8) of the JPEG behind {@code stream}; 1 when the image is not a JPEG or carries
     * none. The stream position is restored, so the reader that owns it is undisturbed.
     */
    public static int read(ImageReader reader, ImageInputStream stream) {
        try {
            if (!"jpeg".equalsIgnoreCase(reader.getFormatName())) return NORMAL;
            long original = stream.getStreamPosition();
            try {
                return scanApp1(stream);
            } finally {
                stream.seek(original);
            }
        } catch (IOException | RuntimeException ignored) {
            // Orientation is a refinement; an unreadable header must not turn a decodable image into a failure.
            return NORMAL;
        }
    }

    /**
     * Walks the marker segments between SOI and the first scan looking for an Exif APP1. The JDK's own JPEG
     * metadata reader is not used because it rejects files that put APP1 ahead of a JFIF segment.
     */
    private static int scanApp1(ImageInputStream stream) throws IOException {
        stream.seek(0);
        if (stream.readUnsignedShort() != 0xFFD8) return NORMAL;
        for (int segments = 0; segments < MAX_SEGMENTS; segments++) {
            int marker = stream.read();
            if (marker != 0xFF) return NORMAL;
            do {
                marker = stream.read();
            } while (marker == 0xFF);
            if (marker < 0 || marker == 0xDA || marker == 0xD9) return NORMAL;
            if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) continue;
            int length = stream.readUnsignedShort() - 2;
            if (length < 0) return NORMAL;
            if (marker == APP1_MARKER && length >= EXIF_HEADER.length) {
                byte[] segment = new byte[length];
                stream.readFully(segment);
                int orientation = parseExifOrientation(segment);
                if (orientation != NORMAL) return orientation;
            } else if (stream.skipBytes(length) < length) {
                return NORMAL;
            }
        }
        return NORMAL;
    }

    /** True when displaying the image upright swaps its width and height (orientations 5 to 8). */
    public static boolean swapsDimensions(int orientation) {
        return orientation >= 5 && orientation <= 8;
    }

    /** Returns the image rotated and mirrored so it displays upright; the same instance for orientation 1. */
    public static BufferedImage apply(BufferedImage source, int orientation) {
        if (orientation <= NORMAL || orientation > 8) return source;
        int width = source.getWidth();
        int height = source.getHeight();
        AffineTransform transform = switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, width, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, width, height);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, height);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, height, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, height, width);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, width);
            default -> throw new IllegalArgumentException("Unknown EXIF orientation " + orientation);
        };
        boolean swap = swapsDimensions(orientation);
        int type = source.getType() == BufferedImage.TYPE_CUSTOM
                ? (source.getColorModel().hasAlpha() ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB)
                : source.getType();
        BufferedImage upright = new BufferedImage(swap ? height : width, swap ? width : height, type);
        Graphics2D graphics = upright.createGraphics();
        try {
            graphics.setComposite(AlphaComposite.Src);
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION,
                    RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);
            graphics.drawImage(source, transform, null);
        } finally {
            graphics.dispose();
        }
        return upright;
    }

    /** Orientation from an APP1 segment body ("Exif\0\0" then a TIFF structure); 1 when it holds none. */
    static int parseExifOrientation(byte[] segment) {
        if (segment == null || segment.length < EXIF_HEADER.length + 8) return NORMAL;
        for (int index = 0; index < EXIF_HEADER.length; index++) {
            if (segment[index] != EXIF_HEADER[index]) return NORMAL;
        }
        int tiff = EXIF_HEADER.length;
        boolean littleEndian;
        if (segment[tiff] == 'I' && segment[tiff + 1] == 'I') littleEndian = true;
        else if (segment[tiff] == 'M' && segment[tiff + 1] == 'M') littleEndian = false;
        else return NORMAL;
        if (readUnsigned(segment, tiff + 2, 2, littleEndian) != 42) return NORMAL;
        long ifd = readUnsigned(segment, tiff + 4, 4, littleEndian);
        if (ifd < 8 || tiff + ifd + 2 > segment.length) return NORMAL;
        int entryCount = (int) readUnsigned(segment, (int) (tiff + ifd), 2, littleEndian);
        for (int entry = 0; entry < entryCount; entry++) {
            long position = tiff + ifd + 2 + 12L * entry;
            if (position + 12 > segment.length) return NORMAL;
            if (readUnsigned(segment, (int) position, 2, littleEndian) != ORIENTATION_TAG) continue;
            // Type 3 (SHORT) with one value: it sits in the first two bytes of the value field.
            long value = readUnsigned(segment, (int) position + 8, 2, littleEndian);
            return value >= 1 && value <= 8 ? (int) value : NORMAL;
        }
        return NORMAL;
    }

    private static long readUnsigned(byte[] bytes, int offset, int length, boolean littleEndian) {
        long value = 0;
        for (int index = 0; index < length; index++) {
            int octet = bytes[offset + (littleEndian ? length - 1 - index : index)] & 0xFF;
            value = (value << 8) | octet;
        }
        return value;
    }
}
