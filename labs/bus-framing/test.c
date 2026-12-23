#include "../check.h"
#include "task.h"

static parser_t parser;
static uint8_t buf[FRAME_MAX_PAYLOAD + FRAME_OVERHEAD];

/* Скормить n байт, вернуть последний результат, отличный от FRAME_NONE */
static frame_result_t feed(const uint8_t *data, size_t n)
{
    frame_result_t last = FRAME_NONE;
    for (size_t i = 0; i < n; i++) {
        frame_result_t r = parser_feed(&parser, data[i]);
        if (r != FRAME_NONE) {
            last = r;
        }
    }
    return last;
}

static void test_crc(void)
{
    const uint8_t text[] = "123456789";
    CHECK_EQ(crc16(0xFFFF, text, 9), 0x29B1);
    CHECK_EQ(crc16(crc16(0xFFFF, text, 4), text + 4, 5), 0x29B1); /* по частям */
    CHECK_EQ(crc16(0xFFFF, text, 0), 0xFFFF);
}

static void test_encode(void)
{
    const uint8_t payload[] = {0x10, 0x20};
    memset(buf, 0xEE, sizeof buf);
    if (!CHECK_EQ(frame_encode(0x07, payload, 2, buf, sizeof buf), 8)) {
        return;
    }
    CHECK_MEM(buf, ((const uint8_t[]){0xA5, 0x01, 0x07, 0x02, 0x10, 0x20}), 6);
    CHECK_EQ(buf[6] | (buf[7] << 8), crc16(0xFFFF, &buf[1], 5));
    CHECK_EQ(buf[8], 0xEE);
    CHECK_EQ(frame_encode(0x07, payload, 2, buf, 7), 0);
    static const uint8_t big[FRAME_MAX_PAYLOAD + 1];
    static uint8_t out[sizeof big + FRAME_OVERHEAD];
    CHECK_EQ(frame_encode(0, big, sizeof big, out, sizeof out), 0);
}

static void test_round_trip(void)
{
    uint8_t payload[FRAME_MAX_PAYLOAD];
    for (size_t i = 0; i < sizeof payload; i++) {
        payload[i] = (uint8_t)(i * 37u);
    }
    parser_reset(&parser);
    for (size_t len = 0; len <= sizeof payload; len++) {
        size_t n = frame_encode((uint8_t)len, payload, len, buf, sizeof buf);
        if (!CHECK_EQ(n, len + FRAME_OVERHEAD)) {
            return;
        }
        CHECK_EQ(feed(buf, n - 1), FRAME_NONE); /* без последнего байта кадра ещё нет */
        CHECK_EQ(parser_feed(&parser, buf[n - 1]), FRAME_READY);
        CHECK_EQ(parser.type, len);
        CHECK_EQ(parser.len, len);
        CHECK_MEM(parser.payload, payload, len);
    }
}

static void test_noise(void)
{
    const uint8_t payload[] = {0xA5, 0xA5, 0x01}; /* SOF внутри данных — обычный байт */
    const uint8_t noise[] = {0x00, 0xFF, 0x13, 0xA5};
    size_t n = frame_encode(3, payload, 3, buf, sizeof buf);
    if (!CHECK(n != 0)) {
        return;
    }
    parser_reset(&parser);
    CHECK_EQ(feed(noise, sizeof noise), FRAME_NONE);
    CHECK_EQ(feed(buf, n), FRAME_READY);
    CHECK_MEM(parser.payload, payload, 3);
}

static void test_errors(void)
{
    const uint8_t payload[] = {1, 2, 3, 4};
    size_t n = frame_encode(3, payload, 4, buf, sizeof buf);
    if (!CHECK(n != 0)) {
        return;
    }
    parser_reset(&parser);
    CHECK_EQ(feed((const uint8_t[]){0xA5, 0x02}, 2), FRAME_BAD_VERSION);
    CHECK_EQ(feed((const uint8_t[]){0xA5, 0x01, 0x00, 65}, 4), FRAME_BAD_LEN);
    buf[5] ^= 0x10;
    CHECK_EQ(feed(buf, n), FRAME_BAD_CRC);
    buf[5] ^= 0x10;
    CHECK_EQ(feed(buf, n), FRAME_READY); /* после ошибок приём продолжается */
}

static void test_bit_flips(void)
{
    const uint8_t payload[] = {0xDE, 0xAD, 0xBE, 0xEF};
    size_t n = frame_encode(9, payload, 4, buf, sizeof buf);
    if (!CHECK(n != 0)) {
        return;
    }
    for (size_t bit = 0; bit < n * 8; bit++) { /* любой один перевёрнутый бит губит кадр */
        buf[bit / 8] ^= (uint8_t)(1u << (bit % 8));
        parser_reset(&parser);
        CHECK(feed(buf, n) != FRAME_READY);
        buf[bit / 8] ^= (uint8_t)(1u << (bit % 8));
    }
}

static void test_reset(void)
{
    size_t n = frame_encode(1, (const uint8_t[]){7}, 1, buf, sizeof buf);
    if (!CHECK(n != 0)) {
        return;
    }
    parser_reset(&parser);
    feed(buf, 4); /* передатчик замолчал посреди кадра */
    parser_reset(&parser);
    CHECK_EQ(feed(buf, n), FRAME_READY);
}

int main(void)
{
    check_begin();
    RUN("CRC-16", test_crc);
    RUN("сборка кадра", test_encode);
    RUN("приём кадров любой длины", test_round_trip);
    RUN("мусор перед кадром", test_noise);
    RUN("ошибки и восстановление", test_errors);
    RUN("перевёрнутый бит", test_bit_flips);
    RUN("сброс после паузы", test_reset);
    return check_end();
}
