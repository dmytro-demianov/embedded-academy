#include "task.h"

uint16_t get_u16_le(const uint8_t *p)
{
    return 0; /* TODO */
}

uint16_t get_u16_be(const uint8_t *p)
{
    return 0; /* TODO */
}

uint32_t get_u32_le(const uint8_t *p)
{
    return 0; /* TODO: p[3] << 24 — это сдвиг какого типа? */
}

bool reading_decode(const uint8_t *buf, size_t len, reading_t *out)
{
    return false; /* TODO: без приведения (reading_t *)buf */
}

size_t reading_encode(const reading_t *in, uint8_t *buf, size_t cap)
{
    return 0; /* TODO */
}
