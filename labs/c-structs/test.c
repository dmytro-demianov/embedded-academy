#include "../check.h"
#include "task.h"

/* id 7, годен, батарея 5, uptime 0x89ABCDEF, −12,34 °C, 1013,2 гПа */
static const uint8_t frame[READING_WIRE_SIZE] = {
    0x07, 0x0B, 0xEF, 0xCD, 0xAB, 0x89, 0x2E, 0xFB, 0x27, 0x94,
};

static void test_getters(void)
{
    const uint8_t b[] = {0x00, 0x12, 0x34, 0x56, 0xF8};
    CHECK_EQ(get_u16_le(&b[1]), 0x3412);
    CHECK_EQ(get_u16_be(&b[1]), 0x1234);
    CHECK_EQ(get_u32_le(&b[1]), 0xF8563412u); /* старший байт ≥ 0x80, адрес не кратен 4 */
}

static void check_decoded(const uint8_t *buf)
{
    reading_t r = {0};
    if (!CHECK(reading_decode(buf, READING_WIRE_SIZE, &r))) {
        return;
    }
    CHECK_EQ(r.id, 7);
    CHECK(r.valid);
    CHECK_EQ(r.battery, 5);
    CHECK_EQ(r.uptime_ms, 0x89ABCDEFu);
    CHECK_EQ(r.temp_centi, -1234);
    CHECK_EQ(r.pressure, 10132);
}

static void test_decode(void)
{
    uint8_t shifted[READING_WIRE_SIZE + 3];
    for (size_t shift = 0; shift < 4; shift++) { /* кадр может начаться с любого адреса */
        memcpy(shifted + shift, frame, sizeof frame);
        check_decoded(shifted + shift);
    }
}

static void test_short(void)
{
    reading_t r = {.id = 99};
    CHECK(!reading_decode(frame, READING_WIRE_SIZE - 1, &r));
    CHECK(!reading_decode(frame, 0, &r));
    CHECK_EQ(r.id, 99);
}

static void test_encode(void)
{
    const reading_t r = {.uptime_ms = 0x89ABCDEFu, .temp_centi = -1234, .pressure = 10132,
                         .id = 7, .battery = 5, .valid = true};
    uint8_t buf[READING_WIRE_SIZE + 1];
    memset(buf, 0xEE, sizeof buf);
    CHECK_EQ(reading_encode(&r, buf, sizeof buf), READING_WIRE_SIZE);
    CHECK_MEM(buf, frame, sizeof frame);
    CHECK_EQ(buf[READING_WIRE_SIZE], 0xEE);
}

static void test_encode_refuse(void)
{
    reading_t r = {.battery = 8};
    uint8_t buf[READING_WIRE_SIZE] = {0xEE};
    CHECK_EQ(reading_encode(&r, buf, sizeof buf), 0);
    r.battery = 7;
    CHECK_EQ(reading_encode(&r, buf, sizeof buf - 1), 0);
    CHECK_EQ(buf[0], 0xEE);
    CHECK_EQ(reading_encode(&r, buf, sizeof buf), READING_WIRE_SIZE);
}

int main(void)
{
    check_begin();
    RUN("чтение чисел LE и BE", test_getters);
    RUN("разбор кадра с любого адреса", test_decode);
    RUN("короткий буфер", test_short);
    RUN("сборка кадра", test_encode);
    RUN("отказ при неверных данных", test_encode_refuse);
    return check_end();
}
