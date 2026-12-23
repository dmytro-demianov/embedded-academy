#ifndef TASK_H
#define TASK_H

#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* Размер — степень двойки: остаток от деления считается маской */
enum { RB_SIZE = 16, RB_MASK = RB_SIZE - 1 };

/* Один писатель и один читатель (например, прерывание и главный цикл).
 * head и tail только растут и сами переполняются через UINT32_MAX.
 * Занято = head - tail. Ячейка = индекс & RB_MASK. */
typedef struct {
    uint8_t data[RB_SIZE];
    _Atomic uint32_t head; /* пишет только писатель */
    _Atomic uint32_t tail; /* пишет только читатель */
} ringbuf_t;

void rb_init(ringbuf_t *rb);

/* Сторона писателя. Буфер полон — false, старые данные не затирать */
bool rb_put(ringbuf_t *rb, uint8_t byte);
/* Сторона читателя. Буфер пуст — false, *byte не менять */
bool rb_get(ringbuf_t *rb, uint8_t *byte);
/* Сколько байт лежит в буфере */
uint32_t rb_count(ringbuf_t *rb);
/* Сторона читателя: забрать до max байт, вернуть сколько забрали */
size_t rb_read(ringbuf_t *rb, uint8_t *dst, size_t max);

#endif
