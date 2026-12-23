#include "task.h"

#include <string.h>

uint16_t get_u16_le(const uint8_t *p)
{
    return (uint16_t)(p[0] | (p[1] << 8));
}

uint16_t get_u16_be(const uint8_t *p)
{
    return (uint16_t)((p[0] << 8) | p[1]);
}

uint32_t get_u32_le(const uint8_t *p)
{
    /* Приведение до сдвига: uint8_t превращается в int, и бит 7 уехал бы в знаковый */
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

bool reading_decode(const uint8_t *buf, size_t len, reading_t *out)
{
    if (len < READING_WIRE_SIZE) {
        return false;
    }
    out->id = buf[0];
    out->valid = (buf[1] & 0x01u) != 0;
    out->battery = (buf[1] >> 1) & 0x07u;
    out->uptime_ms = get_u32_le(&buf[2]);
    /* memcpy переносит биты как есть, поэтому результат не зависит от компилятора */
    uint16_t raw = get_u16_le(&buf[6]);
    memcpy(&out->temp_centi, &raw, sizeof raw);
    out->pressure = get_u16_be(&buf[8]);
    return true;
}

size_t reading_encode(const reading_t *in, uint8_t *buf, size_t cap)
{
    if (cap < READING_WIRE_SIZE || in->battery > 7) {
        return 0;
    }
    uint16_t temp = (uint16_t)in->temp_centi;
    buf[0] = in->id;
    buf[1] = (uint8_t)((in->battery << 1) | (in->valid ? 1 : 0));
    buf[2] = (uint8_t)in->uptime_ms;
    buf[3] = (uint8_t)(in->uptime_ms >> 8);
    buf[4] = (uint8_t)(in->uptime_ms >> 16);
    buf[5] = (uint8_t)(in->uptime_ms >> 24);
    buf[6] = (uint8_t)temp;
    buf[7] = (uint8_t)(temp >> 8);
    buf[8] = (uint8_t)(in->pressure >> 8);
    buf[9] = (uint8_t)in->pressure;
    return READING_WIRE_SIZE;
}
