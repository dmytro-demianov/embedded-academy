#include "task.h"

void swap_u32(uint32_t *a, uint32_t *b)
{
    uint32_t tmp = *a;
    *a = *b;
    *b = tmp;
}

bool minmax_i16(const int16_t *begin, const int16_t *end, int16_t *min, int16_t *max)
{
    if (begin == end) {
        return false;
    }
    int16_t lo = *begin;
    int16_t hi = *begin;
    for (const int16_t *p = begin + 1; p != end; p++) {
        if (*p < lo) {
            lo = *p;
        }
        if (*p > hi) {
            hi = *p;
        }
    }
    if (min != NULL) {
        *min = lo;
    }
    if (max != NULL) {
        *max = hi;
    }
    return true;
}

const uint8_t *find_byte(const uint8_t *data, size_t len, uint8_t value)
{
    for (size_t i = 0; i < len; i++) {
        if (data[i] == value) {
            return &data[i];
        }
    }
    return NULL;
}

void reverse_u8(uint8_t *buf, size_t len)
{
    /* Индексы вместо buf + len - 1: при len == 0 такой указатель вышел бы за начало */
    for (size_t i = 0; i < len / 2; i++) {
        uint8_t tmp = buf[i];
        buf[i] = buf[len - 1 - i];
        buf[len - 1 - i] = tmp;
    }
}

uint32_t *copy_words(uint32_t *dst, const uint32_t *src, const uint32_t *src_end)
{
    while (src != src_end) {
        *dst++ = *src++;
    }
    return dst;
}

bool list_remove(struct node **head, struct node *target)
{
    for (struct node **link = head; *link != NULL; link = &(*link)->next) {
        if (*link == target) {
            *link = target->next;
            target->next = NULL;
            return true;
        }
    }
    return false;
}
