#include "task.h"

#include <string.h>

uint16_t crc16(uint16_t crc, const uint8_t *data, size_t len)
{
    for (size_t i = 0; i < len; i++) {
        crc = (uint16_t)(crc ^ (data[i] << 8));
        for (int bit = 0; bit < 8; bit++) {
            crc = (uint16_t)((crc & 0x8000u) != 0 ? (crc << 1) ^ 0x1021u : crc << 1);
        }
    }
    return crc;
}

size_t frame_encode(uint8_t type, const uint8_t *payload, size_t len, uint8_t *out, size_t cap)
{
    if (len > FRAME_MAX_PAYLOAD || cap < len + FRAME_OVERHEAD) {
        return 0;
    }
    out[0] = FRAME_SOF;
    out[1] = FRAME_VERSION;
    out[2] = type;
    out[3] = (uint8_t)len;
    if (len != 0) { /* memcpy с NULL — UB даже при нулевой длине */
        memcpy(&out[4], payload, len);
    }
    uint16_t crc = crc16(0xFFFF, &out[1], len + 3);
    out[4 + len] = (uint8_t)crc;
    out[5 + len] = (uint8_t)(crc >> 8);
    return len + FRAME_OVERHEAD;
}

void parser_reset(parser_t *p)
{
    p->state = PS_SOF;
}

frame_result_t parser_feed(parser_t *p, uint8_t byte)
{
    switch (p->state) {
    case PS_SOF:
        if (byte == FRAME_SOF) {
            p->state = PS_VERSION;
        }
        return FRAME_NONE;

    case PS_VERSION:
        if (byte == FRAME_SOF) {
            return FRAME_NONE; /* прошлый 0xA5 был мусором, настоящий кадр начинается здесь */
        }
        if (byte != FRAME_VERSION) {
            p->state = PS_SOF;
            return FRAME_BAD_VERSION;
        }
        p->crc = crc16(0xFFFF, &byte, 1);
        p->state = PS_TYPE;
        return FRAME_NONE;

    case PS_TYPE:
        p->type = byte;
        p->crc = crc16(p->crc, &byte, 1);
        p->state = PS_LEN;
        return FRAME_NONE;

    case PS_LEN:
        if (byte > FRAME_MAX_PAYLOAD) { /* проверка до записи в payload, а не после */
            p->state = PS_SOF;
            return FRAME_BAD_LEN;
        }
        p->len = byte;
        p->pos = 0;
        p->crc = crc16(p->crc, &byte, 1);
        p->state = byte == 0 ? PS_CRC_LO : PS_PAYLOAD;
        return FRAME_NONE;

    case PS_PAYLOAD:
        p->payload[p->pos++] = byte;
        p->crc = crc16(p->crc, &byte, 1);
        if (p->pos == p->len) {
            p->state = PS_CRC_LO;
        }
        return FRAME_NONE;

    case PS_CRC_LO:
        p->rx_crc = byte;
        p->state = PS_CRC_HI;
        return FRAME_NONE;

    case PS_CRC_HI:
        p->rx_crc = (uint16_t)(p->rx_crc | (byte << 8));
        p->state = PS_SOF;
        return p->rx_crc == p->crc ? FRAME_READY : FRAME_BAD_CRC;
    }
    p->state = PS_SOF; /* испорченное состояние: начинаем заново */
    return FRAME_NONE;
}
