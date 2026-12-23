#ifndef TASK_H
#define TASK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

enum { POOL_BLOCKS = 8, POOL_NONE = 0xFF };

typedef struct {
    uint8_t type;
    uint8_t len;
    uint8_t data[30];
} message_t;

/* Пул из POOL_BLOCKS сообщений. Вся память — внутри структуры, malloc не нужен.
 * Свободные блоки связаны в список по индексам: head -> next[head] -> … -> POOL_NONE */
typedef struct {
    message_t blocks[POOL_BLOCKS];
    uint8_t next[POOL_BLOCKS];
    bool used[POOL_BLOCKS];
    uint8_t head;
    uint8_t free_count;
    uint8_t min_free; /* самый низкий остаток с момента pool_init */
} pool_t;

void pool_init(pool_t *pool);

/* Взять блок за постоянное время. Пул пуст — NULL */
message_t *pool_alloc(pool_t *pool);

/* Вернуть блок. false, если msg — NULL, не начало блока этого пула или уже свободен */
bool pool_free(pool_t *pool, message_t *msg);

#endif
