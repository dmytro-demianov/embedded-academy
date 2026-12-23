#include "task.h"

void swap_u32(uint32_t *a, uint32_t *b)
{
    /* TODO */
}

bool minmax_i16(const int16_t *begin, const int16_t *end, int16_t *min, int16_t *max)
{
    return false; /* TODO */
}

const uint8_t *find_byte(const uint8_t *data, size_t len, uint8_t value)
{
    return NULL; /* TODO */
}

void reverse_u8(uint8_t *buf, size_t len)
{
    /* TODO: какой указатель получится при len == 0? */
}

uint32_t *copy_words(uint32_t *dst, const uint32_t *src, const uint32_t *src_end)
{
    return NULL; /* TODO */
}

bool list_remove(struct node **head, struct node *target)
{
    return false; /* TODO: указатель на «ссылку, которую надо переписать» избавит от особого случая */
}
