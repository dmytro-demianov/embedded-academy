#include "task.h"

void rb_init(ringbuf_t *rb)
{
    /* TODO: atomic_init(&rb->head, 0) и то же для tail */
}

bool rb_put(ringbuf_t *rb, uint8_t byte)
{
    /* TODO: сначала положить байт, потом сдвинуть head.
     * Чтение: atomic_load_explicit(&rb->tail, memory_order_acquire)
     * Запись: atomic_store_explicit(&rb->head, …, memory_order_release) */
    return false;
}

bool rb_get(ringbuf_t *rb, uint8_t *byte)
{
    return false; /* TODO */
}

uint32_t rb_count(ringbuf_t *rb)
{
    return 0; /* TODO */
}

size_t rb_read(ringbuf_t *rb, uint8_t *dst, size_t max)
{
    return 0; /* TODO */
}
