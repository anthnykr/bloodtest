#include <brotli/encode.h>
#include <limits.h>
#include <stdint.h>
#include <zlib.h>

// Blood owns both slices. Zero signals an error, never a compressed stream.
size_t bt_compress_bound(size_t size, uint8_t gzip) {
    if (!gzip) return BrotliEncoderMaxCompressedSize(size);
    if (size > UINT_MAX) return 0;
    size_t bound = compressBound(size) + 12; // gzip header and trailer vs zlib
    return bound <= UINT_MAX ? bound : 0;
}

size_t bt_compress(const uint8_t *src, size_t size, uint8_t *dst, size_t capacity, uint8_t gzip) {
    if (!gzip) {
        return BrotliEncoderCompress(5, BROTLI_DEFAULT_WINDOW, BROTLI_MODE_GENERIC,
                                     size, src, &capacity, dst) ? capacity : 0;
    }
    if (size > UINT_MAX || capacity > UINT_MAX) return 0;
    z_stream stream = {0};
    if (deflateInit2(&stream, 1, Z_DEFLATED, MAX_WBITS + 16, 8, Z_DEFAULT_STRATEGY) != Z_OK) return 0;
    stream.next_in = (Bytef *)src;
    stream.avail_in = size;
    stream.next_out = dst;
    stream.avail_out = capacity;
    int status = deflate(&stream, Z_FINISH);
    deflateEnd(&stream);
    return status == Z_STREAM_END ? stream.total_out : 0;
}
