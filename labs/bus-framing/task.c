#include "task.h"

uint16_t crc16(uint16_t crc, const uint8_t *data, size_t len)
{
    /* TODO: XOR байта в старшую половину crc, затем 8 раз: сдвиг влево,
     * а если выдвинулась единица — ещё и XOR с 0x1021 */
    return 0;
}

size_t frame_encode(uint8_t type, const uint8_t *payload, size_t len, uint8_t *out, size_t cap)
{
    return 0; /* TODO */
}

void parser_reset(parser_t *p)
{
    /* TODO */
}

frame_result_t parser_feed(parser_t *p, uint8_t byte)
{
    /* TODO: switch по p->state. Не забудьте len == 0 и len > FRAME_MAX_PAYLOAD */
    return FRAME_NONE;
}
