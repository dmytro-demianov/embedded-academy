#include "task.h"

void pool_init(pool_t *pool)
{
    /* TODO: связать блоки 0 -> 1 -> … -> 7 -> POOL_NONE, обнулить used, задать счётчики */
}

message_t *pool_alloc(pool_t *pool)
{
    return NULL; /* TODO: снять блок с головы списка, обновить free_count и min_free */
}

bool pool_free(pool_t *pool, message_t *msg)
{
    return false; /* TODO: проверить указатель, затем положить блок в голову списка */
}
