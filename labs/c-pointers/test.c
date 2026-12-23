#include "../check.h"
#include "task.h"

#include <stdlib.h>

static void test_swap(void)
{
    uint32_t a = 1, b = 0xFFFFFFFFu;
    swap_u32(&a, &b);
    CHECK_EQ(a, 0xFFFFFFFFu);
    CHECK_EQ(b, 1);
    swap_u32(&a, &a);
    CHECK_EQ(a, 0xFFFFFFFFu);
}

static void test_minmax(void)
{
    const int16_t v[] = {-5, 12, -300, 7, 299};
    int16_t lo = 1, hi = 1;
    CHECK(minmax_i16(v, v + 5, &lo, &hi));
    CHECK_EQ(lo, -300);
    CHECK_EQ(hi, 299);
    CHECK(minmax_i16(v, v + 2, &lo, NULL));
    CHECK_EQ(lo, -5);
    CHECK(minmax_i16(v + 1, v + 2, NULL, &hi));
    CHECK_EQ(hi, 12);
    CHECK(!minmax_i16(v, v, &lo, &hi));
    CHECK_EQ(lo, -5);
    CHECK_EQ(hi, 12);
}

static void test_find(void)
{
    const uint8_t v[] = {0x10, 0xA5, 0x00, 0xA5};
    CHECK(find_byte(v, 4, 0xA5) == v + 1);
    CHECK(find_byte(v, 4, 0x00) == v + 2);
    CHECK(find_byte(v, 2, 0x00) == NULL);
    CHECK(find_byte(v, 0, 0x10) == NULL);
}

static void test_reverse(void)
{
    uint8_t odd[] = {1, 2, 3};
    uint8_t even[] = {1, 2, 3, 4};
    reverse_u8(odd, 3);
    reverse_u8(even, 4);
    CHECK_MEM(odd, ((const uint8_t[]){3, 2, 1}), 3);
    CHECK_MEM(even, ((const uint8_t[]){4, 3, 2, 1}), 4);
    uint8_t *one = malloc(1); /* отдельный блок: выход за границы заметит AddressSanitizer */
    if (one != NULL) {
        *one = 42;
        reverse_u8(one, 0);
        reverse_u8(one, 1);
        CHECK_EQ(*one, 42);
        free(one);
    }
}

static void test_copy(void)
{
    const uint32_t flash[] = {0x11111111u, 0x22222222u, 0x33333333u};
    uint32_t ram[4] = {0, 0, 0, 0xDEADBEEFu};
    CHECK(copy_words(ram, flash, flash + 3) == ram + 3);
    CHECK_MEM(ram, flash, sizeof flash);
    CHECK_EQ(ram[3], 0xDEADBEEFu);
    CHECK(copy_words(ram, flash, flash) == ram);
}

static void test_list(void)
{
    struct node c = {3, NULL}, b = {2, &c}, a = {1, &b}, other = {9, NULL};
    struct node *head = &a;
    CHECK(!list_remove(&head, &other));
    CHECK(list_remove(&head, &b)); /* из середины */
    CHECK(a.next == &c);
    CHECK(list_remove(&head, &a)); /* первый: меняется сам head */
    CHECK(head == &c);
    CHECK(list_remove(&head, &c));
    CHECK(head == NULL);
    CHECK(!list_remove(&head, &c));
}

int main(void)
{
    check_begin();
    RUN("обмен значениями", test_swap);
    RUN("минимум и максимум диапазона", test_minmax);
    RUN("поиск байта", test_find);
    RUN("разворот буфера", test_reverse);
    RUN("копирование слов", test_copy);
    RUN("удаление из списка", test_list);
    return check_end();
}
