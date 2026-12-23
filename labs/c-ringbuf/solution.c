#include "task.h"

void rb_init(ringbuf_t *rb)
{
    atomic_init(&rb->head, 0);
    atomic_init(&rb->tail, 0);
}

bool rb_put(ringbuf_t *rb, uint8_t byte)
{
    uint32_t head = atomic_load_explicit(&rb->head, memory_order_relaxed); /* свой индекс */
    uint32_t tail = atomic_load_explicit(&rb->tail, memory_order_acquire); /* чужой индекс */
    if (head - tail == RB_SIZE) {
        return false;
    }
    rb->data[head & RB_MASK] = byte;
    /* release: читатель, увидевший новый head, увидит и байт */
    atomic_store_explicit(&rb->head, head + 1, memory_order_release);
    return true;
}

bool rb_get(ringbuf_t *rb, uint8_t *byte)
{
    uint32_t tail = atomic_load_explicit(&rb->tail, memory_order_relaxed);
    uint32_t head = atomic_load_explicit(&rb->head, memory_order_acquire);
    if (head == tail) {
        return false;
    }
    *byte = rb->data[tail & RB_MASK];
    atomic_store_explicit(&rb->tail, tail + 1, memory_order_release);
    return true;
}

uint32_t rb_count(ringbuf_t *rb)
{
    /* Сначала tail: если между чтениями писатель добавит байт, разность не станет отрицательной */
    uint32_t tail = atomic_load_explicit(&rb->tail, memory_order_acquire);
    return atomic_load_explicit(&rb->head, memory_order_acquire) - tail;
}

size_t rb_read(ringbuf_t *rb, uint8_t *dst, size_t max)
{
    size_t n = 0;
    while (n < max && rb_get(rb, &dst[n])) {
        n++;
    }
    return n;
}
