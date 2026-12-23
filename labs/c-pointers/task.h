#ifndef TASK_H
#define TASK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* Поменять значения местами */
void swap_u32(uint32_t *a, uint32_t *b);

/* Минимум и максимум в полуинтервале [begin, end).
 * Пустой диапазон — вернуть false и ничего не писать.
 * min или max может быть NULL: значит, это значение вызывающему не нужно. */
bool minmax_i16(const int16_t *begin, const int16_t *end, int16_t *min, int16_t *max);

/* Указатель на первый байт, равный value, или NULL */
const uint8_t *find_byte(const uint8_t *data, size_t len, uint8_t value);

/* Развернуть буфер на месте. len может быть 0 */
void reverse_u8(uint8_t *buf, size_t len);

/* Скопировать слова из [src, src_end) в dst — так startup-код переносит .data в RAM.
 * Вернуть указатель на место сразу за последним записанным словом. */
uint32_t *copy_words(uint32_t *dst, const uint32_t *src, const uint32_t *src_end);

struct node {
    int value;
    struct node *next;
};

/* Вынуть target из односвязного списка. Вернуть false, если его там нет */
bool list_remove(struct node **head, struct node *target);

#endif
