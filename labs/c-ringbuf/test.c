#include "../check.h"
#include "task.h"

#include <pthread.h>
#include <sched.h>

static ringbuf_t rb;

static void test_empty(void)
{
    uint8_t b = 0xEE;
    rb_init(&rb);
    CHECK_EQ(rb_count(&rb), 0);
    CHECK(!rb_get(&rb, &b));
    CHECK_EQ(b, 0xEE);
    CHECK(rb_put(&rb, 1));
    CHECK_EQ(rb_count(&rb), 1);
    CHECK(rb_get(&rb, &b));
    CHECK_EQ(b, 1);
}

static void test_full(void)
{
    uint8_t b = 0;
    rb_init(&rb);
    for (int i = 0; i < RB_SIZE; i++) { /* работают все 16 ячеек, а не 15 */
        CHECK(rb_put(&rb, (uint8_t)(100 + i)));
    }
    CHECK_EQ(rb_count(&rb), RB_SIZE);
    CHECK(!rb_put(&rb, 0xFF));
    for (int i = 0; i < RB_SIZE; i++) {
        CHECK(rb_get(&rb, &b));
        CHECK_EQ(b, 100 + i);
    }
    CHECK(!rb_get(&rb, &b));
}

static void test_index_wrap(void)
{
    rb_init(&rb);
    atomic_store(&rb.head, UINT32_MAX - 2); /* индексы вот-вот переполнятся */
    atomic_store(&rb.tail, UINT32_MAX - 2);
    for (int i = 0; i < RB_SIZE; i++) {
        CHECK(rb_put(&rb, (uint8_t)i));
    }
    CHECK(!rb_put(&rb, 0xFF));
    CHECK_EQ(rb_count(&rb), RB_SIZE);
    for (int i = 0; i < RB_SIZE; i++) {
        uint8_t b = 0xEE;
        CHECK(rb_get(&rb, &b));
        CHECK_EQ(b, i);
    }
}

static void test_read(void)
{
    uint8_t dst[RB_SIZE + 1];
    memset(dst, 0xEE, sizeof dst);
    rb_init(&rb);
    for (int i = 0; i < 5; i++) {
        rb_put(&rb, (uint8_t)i);
    }
    CHECK_EQ(rb_read(&rb, dst, 3), 3);
    CHECK_EQ(dst[3], 0xEE);
    CHECK_EQ(rb_read(&rb, dst + 3, sizeof dst - 3), 2);
    CHECK_MEM(dst, ((const uint8_t[]){0, 1, 2, 3, 4, 0xEE}), 6);
    CHECK_EQ(rb_read(&rb, dst, sizeof dst), 0);
}

enum { STREAM = 100000 };

static void *producer(void *arg)
{
    (void)arg;
    for (uint32_t i = 0; i < STREAM; i++) {
        while (!rb_put(&rb, (uint8_t)(i * 7u))) {
            sched_yield();
        }
    }
    return NULL;
}

static void test_threads(void)
{
    pthread_t t;
    uint32_t wrong = 0;
    rb_init(&rb);
    if (!CHECK(rb_put(&rb, 1))) { /* пока rb_put не готов, потоки не запускаем */
        return;
    }
    rb_init(&rb);
    if (!CHECK(pthread_create(&t, NULL, producer, NULL) == 0)) {
        return;
    }
    for (uint32_t i = 0; i < STREAM; i++) {
        uint8_t b = 0;
        while (!rb_get(&rb, &b)) {
            sched_yield();
        }
        wrong += b != (uint8_t)(i * 7u);
    }
    pthread_join(t, NULL);
    CHECK_EQ(wrong, 0);
    CHECK_EQ(rb_count(&rb), 0);
}

int main(void)
{
    check_begin();
    RUN("пустой буфер", test_empty);
    RUN("полный буфер", test_full);
    RUN("переполнение индексов", test_index_wrap);
    RUN("чтение пачкой", test_read);
    RUN("писатель и читатель в разных потоках", test_threads);
    return check_end();
}
