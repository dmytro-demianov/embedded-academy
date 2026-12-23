#include "../check.h"
#include "task.h"

static pool_t pool; /* статическая память: размер известен при сборке */

static void test_take_all(void)
{
    message_t *m[POOL_BLOCKS];
    pool_init(&pool);
    CHECK_EQ(pool.free_count, POOL_BLOCKS);
    for (int i = 0; i < POOL_BLOCKS; i++) {
        m[i] = pool_alloc(&pool);
        if (!CHECK(m[i] != NULL)) {
            return;
        }
        memset(m[i], i, sizeof *m[i]);
    }
    CHECK(pool_alloc(&pool) == NULL);
    CHECK_EQ(pool.free_count, 0);
    for (int i = 0; i < POOL_BLOCKS; i++) { /* блоки не пересекаются */
        CHECK_EQ(m[i]->type, i);
        CHECK_EQ(m[i]->data[29], i);
    }
}

static void test_reuse(void)
{
    pool_init(&pool);
    for (int round = 0; round < 1000; round++) {
        message_t *a = pool_alloc(&pool);
        message_t *b = pool_alloc(&pool);
        if (!CHECK(a != NULL && b != NULL) || !CHECK(a != b)) {
            return;
        }
        CHECK(pool_free(&pool, a));
        CHECK(pool_free(&pool, b));
    }
    CHECK_EQ(pool.free_count, POOL_BLOCKS);
    for (int i = 0; i < POOL_BLOCKS; i++) {
        CHECK(pool_alloc(&pool) != NULL);
    }
}

static void test_bad_free(void)
{
    static message_t foreign;
    pool_init(&pool);
    message_t *a = pool_alloc(&pool);
    if (!CHECK(a != NULL)) {
        return;
    }
    CHECK(!pool_free(&pool, NULL));
    CHECK(!pool_free(&pool, &foreign));
    CHECK(!pool_free(&pool, (message_t *)(void *)&a->data[0])); /* середина блока */
    CHECK(!pool_free(&pool, a + 1));                            /* блок ещё не выдавали */
    CHECK(pool_free(&pool, a));
    CHECK(!pool_free(&pool, a)); /* двойное освобождение */
    CHECK_EQ(pool.free_count, POOL_BLOCKS);
}

static void test_watermark(void)
{
    pool_init(&pool);
    CHECK_EQ(pool.min_free, POOL_BLOCKS);
    message_t *m[3];
    for (int i = 0; i < 3; i++) {
        m[i] = pool_alloc(&pool);
    }
    for (int i = 0; i < 3; i++) {
        CHECK(pool_free(&pool, m[i]));
    }
    pool_alloc(&pool);
    CHECK_EQ(pool.min_free, POOL_BLOCKS - 3);
}

int main(void)
{
    check_begin();
    RUN("выдать все блоки и отказать на следующем", test_take_all);
    RUN("повторное использование блоков", test_reuse);
    RUN("отказ на неверном указателе и двойном освобождении", test_bad_free);
    RUN("минимальный остаток", test_watermark);
    return check_end();
}
