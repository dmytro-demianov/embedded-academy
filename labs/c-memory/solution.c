#include "task.h"

void pool_init(pool_t *pool)
{
    for (uint8_t i = 0; i < POOL_BLOCKS; i++) {
        pool->next[i] = (uint8_t)(i + 1);
        pool->used[i] = false;
    }
    pool->next[POOL_BLOCKS - 1] = POOL_NONE;
    pool->head = 0;
    pool->free_count = POOL_BLOCKS;
    pool->min_free = POOL_BLOCKS;
}

message_t *pool_alloc(pool_t *pool)
{
    if (pool->head == POOL_NONE) {
        return NULL;
    }
    uint8_t i = pool->head;
    pool->head = pool->next[i];
    pool->used[i] = true;
    pool->free_count--;
    if (pool->free_count < pool->min_free) {
        pool->min_free = pool->free_count;
    }
    return &pool->blocks[i];
}

bool pool_free(pool_t *pool, message_t *msg)
{
    /* Сравнивать < и > указатели на разные объекты нельзя, числа uintptr_t — можно.
     * Адрес ниже пула даст после вычитания огромное смещение и тоже не пройдёт. */
    uintptr_t offset = (uintptr_t)msg - (uintptr_t)pool->blocks;
    if (offset >= sizeof pool->blocks || offset % sizeof(message_t) != 0) {
        return false;
    }
    uint8_t i = (uint8_t)(offset / sizeof(message_t));
    if (!pool->used[i]) {
        return false;
    }
    pool->used[i] = false;
    pool->next[i] = pool->head;
    pool->head = i;
    pool->free_count++;
    return true;
}
